const digits = ["", "mot", "hai", "ba", "bon", "nam", "sau", "bay", "tam", "chin", "muoi"];
function numberOf(word: string) {
  return /^[1-9][0-9]{0,5}$/.test(word) ? Number(word) : digits.indexOf(word);
}

export function numberedHandCommand(raw: string, current?: number): {finish?: number; start?: number} | null {
  const text = raw.normalize("NFD").toLowerCase().replace(/đ/g, "d").replace(/[\u0300-\u036f]/g, "")
    .trim().replace(/[.!]$/, "").replace(/\s+/g, " ");
  if (current && Number.isSafeInteger(current) && current > 0 && current < 999999
    && /^ket thuc (?:van|hand)[,.]? bat dau (?:van|hand) (?:tiep theo|tiep|ke tiep|moi)$/.test(text)) {
    return {finish: current, start: current + 1};
  }
  // A separately finalized start is valid only in setup (checked by the caller).
  if (current && Number.isSafeInteger(current) && current > 1 && current <= 999999
    && /^bat dau (?:hand|van) tiep theo$/.test(text)) return {start:current};
  const [end, begin, extra] = text.split(/,? (?=bat dau )/);
  if (extra !== undefined) return null;
  const finish = numberOf(/^ket thuc (?:van|hand) (?:so )?(\w+)$/.exec(end)?.[1] ?? "");
  const start = numberOf(/^bat dau (?:van|hand) (?:so )?(\w+)$/.exec(begin ?? end)?.[1] ?? "");
  if (begin !== undefined) return finish > 0 && start === finish + 1 ? {finish, start} : null;
  return finish > 0 ? {finish} : start > 0 ? {start} : null;
}
