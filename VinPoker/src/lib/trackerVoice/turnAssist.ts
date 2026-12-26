// Shared by the tablet and the Edge validator. Actor binding still requires a fresh hand version.
type TurnRuntime = {
  ok: boolean; can_mint_session: boolean; read_only: boolean; correction_pending: boolean;
  config: {
    enabled: boolean; configured_mode: string; server_auto_allowed: boolean;
    spoken_amount_unit: number; amount_unit_confirmed: boolean; correction_state: string;
  };
  active_hand: { hand_id: string; state_version: string; status: string } | null;
};

export function permitsTurnAssist(runtime: TurnRuntime | null, handId?: string | null, version?: string | null) {
  const config = runtime?.config;
  return Boolean(handId && version && runtime?.ok === true && runtime.can_mint_session === true
    && runtime.read_only === false && runtime.correction_pending === false
    && config?.enabled === true && config.configured_mode === "assist" && config.server_auto_allowed === true
    && config.correction_state === "ready" && config.spoken_amount_unit === 1 && config.amount_unit_confirmed === true
    && runtime.active_hand?.status === "in_progress" && runtime.active_hand.hand_id === handId
    && runtime.active_hand.state_version === version);
}
