const digestPath = "/club/admin/daily-digest";

const supportGroups = ["reopen-7","guests","club-open","club-review","backlog","seat-waiting","case-open","case-verified","case-staff","case-unknown","orders","seat-review","served","model-costs","lookups","support","work","food-bot","food-staff","seat-paid","seat-bot","seat-seated","seat-history","seat-refunded","seat-closed","bot-entries","ratings","invitations","campaign"] as const;
export type SupportGroup = typeof supportGroups[number];
// Both the initial jump and the post-load adjustment need the same alignment.
export function digestScrollBlock(group:string) {
  return ["guests","club-open","club-review","model-costs","lookups","cases","ratings","invitations","campaign"].includes(group)
    ? "start" : "center";
}
export function digestSourceGroup(search: URLSearchParams): SupportGroup | undefined {
  const group = search.get("supportGroup");
  return supportGroups.find(value => value === group);
}

// Undefined means an unversioned link. Null means a malformed source.
export function digestSourceRevision(search: URLSearchParams): number | undefined | null {
  const revision = search.get("supportRevision");
  if (search.has("supportGroup") && (revision === null ||
      search.getAll("supportGroup").length !== 1 || !digestSourceGroup(search))) return null;
  if (revision === null) return undefined;
  if (!search.get("club") || !search.get("date") ||
      ["club","date","supportRevision"].some(key => search.getAll(key).length !== 1) ||
      !/^[1-9]\d{0,9}$/.test(revision) || Number(revision) > 2147483647) return null;
  return Number(revision);
}

// Preserve explicit scope through login. Only the digest route resolves access.
export function digestLoginUrl(search: URLSearchParams) {
  const scope = new URLSearchParams();
  for (const key of ["club", "date", "supportRevision", "supportGroup"]) {
    for (const value of search.getAll(key)) scope.append(key, value);
  }
  const query = scope.toString();
  return "/auth?next=" + encodeURIComponent(digestPath + (query ? "?" + query : ""));
}

export function digestReturnTarget(next: string | null) {
  if (next === digestPath) return digestPath;
  if (!next?.startsWith(digestPath + "?")) return null;
  const query = new URLSearchParams(next.slice(digestPath.length + 1));
  const revision = digestSourceRevision(query);
  if (revision === null) return null;
  const club = query.get("club");
  const day = query.get("date");
  if (club !== null && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(club)) return null;
  if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const scope = new URLSearchParams();
  if (club !== null) scope.set("club", club);
  if (day !== null) scope.set("date", day);
  if (revision !== undefined) scope.set("supportRevision",String(revision));
  const group = digestSourceGroup(query);
  if (group) scope.set("supportGroup",group);
  const target = digestPath + "?" + scope.toString();
  return scope.toString() && target === next ? target : null;
}
