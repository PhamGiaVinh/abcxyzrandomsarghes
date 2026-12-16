// A return path is a hint. ReceptionDesk always rechecks membership on arrival.
const clubId = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

export function receptionPath(clubs: string[]): string | null {
  if (clubs.length === 0) return "/reception";
  if (clubs.length !== 1 || !clubId.test(clubs[0])) return null;
  return "/reception?club=" + clubs[0].toLowerCase();
}

export function receptionReturnPath(next: string | null): string | null {
  if (next === "/reception") return next;
  const prefix = "/reception?club=";
  return next?.startsWith(prefix) ? receptionPath([next.slice(prefix.length)]) : null;
}
