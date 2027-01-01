import i18n from "@/i18n";

type SupaErr = { message?: string; details?: string; detail?: string; hint?: string; code?: string } | null | undefined;
type Shortage = { name: string; need?: number; on_hand?: number };

const fmtQty = (n?: number): string =>
  n == null || !Number.isFinite(n) ? "?" : String(Number.isInteger(n) ? n : Math.round(n * 100) / 100);

function parseShortages(detail?: string): Shortage[] {
  if (!detail) return [];
  try {
    const rows: unknown = JSON.parse(detail);
    if (!Array.isArray(rows) || !rows.every(row => typeof row?.name === "string" && row.name.trim())) return [];
    return rows;
  } catch {
    return [];
  }
}

// Match whole tokens so SHIFT_NOT_FOUND is never mistaken for NOT_FOUND.
// Only known codes and structured item fields may appear in guest or staff UI.
function isBusinessCode(token: string): boolean {
  return /^[A-Z][A-Za-z0-9_]*$/.test(token) &&
    typeof i18n.getResource("vi", "translation", "fnbErrors." + token) === "string";
}

export function mapFnbError(input: string | SupaErr): string {
  const error = typeof input === "string" ? null : input;
  const code = typeof input === "string" ? input :
    typeof error?.message === "string" ? error.message.split(/[^A-Za-z0-9_]+/).find(isBusinessCode) : undefined;
  if (!code || !isBusinessCode(code)) return i18n.t("fnbErrors.fallback");

  if (error && (code === "RECIPE_REQUIRED" || code === "INSUFFICIENT_STOCK")) {
    const items = parseShortages(error.details ?? error.detail);
    if (items.length) {
      if (code === "RECIPE_REQUIRED") {
        return i18n.t("fnbErrors.recipeItems", { list: items.map(item => item.name).join(", ") });
      }
      const list = items.map(item => i18n.t("fnbErrors.shortItem", {
        name: item.name, need: fmtQty(item.need), available: fmtQty(item.on_hand),
      })).join(", ");
      return i18n.t("fnbErrors.shortItems", { list });
    }
  }
  return i18n.t("fnbErrors." + code);
}
