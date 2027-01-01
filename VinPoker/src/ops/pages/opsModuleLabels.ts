import type { TFunction } from "i18next";
import type { OpsModuleDefinition } from "@/ops/registry/opsModuleRegistry";

export function moduleLabel(t: TFunction, module: OpsModuleDefinition) {
  switch (module.id) {
    case "club-admin": return t("opsEntry.clubAdmin");
    case "cashier": return t("opsMenu.cashier");
    case "daily-digest": return t("opsMenu.daily");
    case "finance": return t("opsEntry.finance");
    case "accountant": return t("opsMenu.accounting");
    default: return module.title;
  }
}

export function moduleDescription(t: TFunction, module: OpsModuleDefinition) {
  return t(module.id === "finance" ? "opsEntry.financeHint" : "opsEntry." + module.id);
}
