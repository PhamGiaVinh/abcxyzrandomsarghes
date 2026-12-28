const digestPath = "/club/admin/daily-digest";

// Preserve explicit scope through login. Only the digest route resolves access.
export function digestLoginUrl(search: URLSearchParams) {
  const scope = new URLSearchParams();
  for (const key of ["club", "date"]) {
    for (const value of search.getAll(key)) scope.append(key, value);
  }
  const query = scope.toString();
  return "/auth?next=" + encodeURIComponent(digestPath + (query ? "?" + query : ""));
}

export function digestReturnTarget(next: string | null) {
  if (next === digestPath) return digestPath;
  if (!next?.startsWith(digestPath + "?")) return null;
  const query = new URLSearchParams(next.slice(digestPath.length + 1));
  const club = query.get("club");
  const day = query.get("date");
  if (club !== null && !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(club)) return null;
  if (day !== null && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const scope = new URLSearchParams();
  if (club !== null) scope.set("club", club);
  if (day !== null) scope.set("date", day);
  const target = digestPath + "?" + scope.toString();
  return scope.toString() && target === next ? target : null;
}
