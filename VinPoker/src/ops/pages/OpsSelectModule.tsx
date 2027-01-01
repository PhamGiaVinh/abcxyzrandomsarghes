import { useTranslation } from "react-i18next";
import { moduleDescription, moduleLabel } from "./opsModuleLabels";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Banknote,
  ChevronRight,
  Boxes,
  CalendarRange,
  ClipboardList,
  ChefHat,
  CircleDollarSign,
  Grid3X3,
  Megaphone,
  RadioTower,
  ShieldCheck,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import { useOpsCapabilities } from "@/ops/auth/OpsCapabilityProvider";
import { OpsAccessDenied, OpsLoading } from "@/ops/pages/OpsEntryResolver";
import {
  type OpsModuleDefinition,
  type OpsModuleGroup,
  type OpsModuleId,
} from "@/ops/registry/opsModuleRegistry";
import { useOpsWorkspace } from "@/ops/workspace/OpsWorkspaceProvider";
import { OpsIntelligenceEntryGate } from "@/ops/intelligence/OpsIntelligenceEntryGate";

const GROUPS: readonly OpsModuleGroup[] = ["CORE", "SERVICE", "CONTROL", "PLANNING"];

const ICONS: Record<OpsModuleId, LucideIcon> = {
  "club-admin": ShieldCheck,
  floor: Grid3X3,
  cashier: Banknote,
  tracker: RadioTower,
  "dealer-control": UsersRound,
  fnb: ChefHat,
  marketing: Megaphone,
  "chip-ops": Boxes,
  "daily-digest": ClipboardList,
  finance: CircleDollarSign,
  accountant: CircleDollarSign,
  series: CalendarRange,
};

export default function OpsSelectModule() {
  const { t } = useTranslation();
  const capabilities = useOpsCapabilities();
  const workspace = useOpsWorkspace();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const spacesOnly = params.get("view") === "spaces";

  if (capabilities.loading) return <OpsLoading label={t("opsEntry.access")} />;
  if (capabilities.scopeError) return <OpsAccessDenied message={capabilities.scopeError} />;
  if (!capabilities.hasAnyAccess) return <OpsAccessDenied message={t("opsEntry.none")} />;

  return <OpsIntelligenceEntryGate fallback={<OpsModuleSelector capabilities={capabilities} workspace={workspace} navigate={navigate} spacesOnly={spacesOnly} />} />;
}

function OpsModuleSelector({
  capabilities,
  workspace,
  navigate,
  spacesOnly,
}: {
  capabilities: ReturnType<typeof useOpsCapabilities>;
  workspace: ReturnType<typeof useOpsWorkspace>;
  navigate: ReturnType<typeof useNavigate>;
  spacesOnly: boolean;
}) {
  const { t } = useTranslation();
  const openModule = (module: OpsModuleDefinition) => {
    if (module.defaultState === "BLOCKED" || module.defaultState === "DISABLED") return;
    const clubIds = capabilities.moduleClubIds(module.id);
    if (!capabilities.isSuperAdmin && clubIds.length === 1) {
      void workspace.selectWorkspace(module, clubIds[0]);
      return;
    }
    navigate(module.route);
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 pb-8 text-[var(--ops-text)]">
      <header className="border-b border-[var(--ops-line-strong)] pb-5">
        <h1 className="text-2xl font-semibold leading-tight sm:text-3xl">
          {t(spacesOnly ? "opsEntry.spaces" : "opsEntry.title")}
        </h1>
        <p className="mt-2 max-w-xl text-sm leading-6 text-[var(--ops-muted)]">{t("opsEntry.intro")}</p>
        {capabilities.capabilitySource === "legacy" && (
          <p className="mt-3 text-sm text-[var(--ops-neon)]">{t("opsEntry.legacy")}</p>
        )}
      </header>
      {GROUPS.map(group => {
        const modules = capabilities.availableModules.filter(module => module.group === group);
        if (!modules.length) return null;
        return (
          <section key={group} aria-labelledby={`ops-group-${group}`}>
            <h2 id={`ops-group-${group}`} className="mb-2 text-base font-semibold text-[var(--ops-neon)]">
              {t(group === "SERVICE" ? "opsMenu.service" : "opsEntry." + group)}
            </h2>
            <div className="overflow-hidden rounded-2xl border border-[var(--ops-line-strong)] bg-[var(--ops-surface)]">
              {modules.map(module => (
                <ModuleRow
                  key={module.id}
                  module={module}
                  clubCount={capabilities.isSuperAdmin ? null : capabilities.moduleClubIds(module.id).length}
                  onOpen={() => openModule(module)}
                />
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ModuleRow({
  module, clubCount, onOpen,
}: {
  module: OpsModuleDefinition;
  clubCount: number | null;
  onOpen: () => void;
}) {
  const { t } = useTranslation();
  const Icon = ICONS[module.id];
  const locked = module.defaultState === "BLOCKED" || module.defaultState === "DISABLED";
  const name = moduleLabel(t, module);
  const hintId = "ops-hint-" + module.id;
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={locked}
      aria-label={locked ? name : t("opsEntry.open", { name })}
      aria-describedby={hintId}
      className="flex w-full items-center gap-3 border-b border-[var(--ops-line)] px-3 py-4 text-left last:border-b-0 enabled:hover:bg-[var(--ops-surface-hi)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ops-neon)] sm:gap-4 sm:px-5"
    >
      <Icon aria-hidden className="h-5 w-5 shrink-0 text-[var(--ops-neon)]" />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <span className="block text-base font-semibold">{name}</span>
        <span id={hintId} className="mt-1 block text-sm leading-5 text-[var(--ops-muted)]">
          {moduleDescription(t, module)}
          <span className="mt-1.5 block text-xs leading-5 text-[var(--ops-muted)]">
            {clubCount === null ? t("opsEntry.chooseAfter") : t("opsEntry.count", { total: clubCount })}
            {" · "}{t("opsEntry." + module.sideEffectClass)}
          </span>
          {module.defaultState !== "LIVE" && (
            <span className="block text-xs font-medium text-[var(--ops-neon)]">{t("opsEntry." + module.defaultState)}</span>
          )}
          {locked && module.disabledReasonCode && <span className="block text-xs">{module.disabledReasonCode}</span>}
        </span>
      </span>
      {!locked && <ChevronRight aria-hidden className="h-5 w-5 shrink-0 text-[var(--ops-neon)]" />}
    </button>
  );
}
