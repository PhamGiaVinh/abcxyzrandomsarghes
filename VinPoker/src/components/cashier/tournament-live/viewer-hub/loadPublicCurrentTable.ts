type Rpc = (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;

/** Resolve an unselected spectator through the public catalog, never private seats. */
export async function loadPublicCurrentTable(rpc: Rpc, tournamentId: string, tableId: string | null, includeLastHand = true) {
  if (tableId) return readTable(rpc, tournamentId, tableId, includeLastHand);
  const response = await rpc("get_public_tournament_viewer_snapshot_v2", {
    p_tournament_id: tournamentId, p_table_ids: [], p_sections: ["tables"], p_known_revisions: {},
  });
  if (response.error) return response;
  const snapshot = response.data as { ok?: boolean; access?: string; tournamentId?: string; sections?: { tables?: { catalog?: { tableId?: string }[] } } } | null;
  if (snapshot?.access === "revoked") return { data: { access: "revoked" }, error: null };
  if (snapshot?.ok !== true || snapshot.access !== "public" || snapshot.tournamentId !== tournamentId
    || !Array.isArray(snapshot.sections?.tables?.catalog)) {
    return { data: null, error: { message: "invalid_public_table_catalog" } };
  }
  const catalog = snapshot.sections.tables.catalog;
  for (const [index, row] of catalog.entries()) {
    if (!row?.tableId) return { data: null, error: { message: "invalid_public_table_catalog" } };
    const result = await readTable(rpc, tournamentId, row.tableId, includeLastHand);
    const table = result.data as { access?: string; state?: string; tableId?: string } | null;
    if (result.error || table?.access !== "public" || table.state !== "closed"
      || table.tableId !== row.tableId || index === catalog.length - 1) return result;
  }
  return { data: { access: "public", state: "waiting", tableId: null, tableSessionId: null, hand: null }, error: null };
}

async function readTable(rpc: Rpc, tournamentId: string, scope: string, includeLastHand: boolean) {
  const response = await rpc("get_public_tournament_table_live_or_last_hand_v2", {
    p_tournament_id: tournamentId, p_tournament_table_id: scope,
  });
  const data = response.data as { access?: string; state?: string; tableId?: string; tableSessionId?: string } | null;
  if (!response.error && !includeLastHand && data?.access === "public" && data.state === "last_completed") {
    return { data: { access: "public", state: "waiting", tableId: data.tableId,
      tableSessionId: data.tableSessionId, hand: null }, error: null };
  }
  return response;
}
