import { BookOpen, LayoutGrid, Carrot, CookingPot, PackagePlus, ClipboardCheck, Users, ChartColumn, QrCode, Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useFnbVenue } from "@/hooks/useFnbVenue";
import { FnbVenuePicker } from "@/components/fnb/FnbVenuePicker";
import { Navigate } from "react-router-dom";
import { FEATURES } from "@/lib/featureFlags";
import { useAuth } from "@/hooks/useAuth";
import { FnbClubReadError } from "@/components/fnb/FnbClubReadError";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CategoryManager } from "@/components/fnb/admin/CategoryManager";
import { MenuManager } from "@/components/fnb/admin/MenuManager";
import { FnbSettingsPanel } from "@/components/fnb/admin/FnbSettingsPanel";
import { IngredientManager } from "@/components/fnb/admin/IngredientManager";
import { RecipeEditor } from "@/components/fnb/admin/RecipeEditor";
import { StockInForm } from "@/components/fnb/admin/StockInForm";
import { StocktakeBoard } from "@/components/fnb/admin/StocktakeBoard";
import { FnbStaffManager } from "@/components/fnb/admin/FnbStaffManager";
import { FnbReportPanel } from "@/components/fnb/FnbReportPanel";
import { FnbTableQrManager } from "@/components/fnb/admin/FnbTableQrManager";

/**
 * F&B admin (/fnb/admin) — owner-only menu/inventory/settings management. Gate: FEATURES.fnbModule.
 * F2 ships the shell + Thực đơn / Danh mục / Cài đặt. Inventory + Nhân sự tabs are added by F3/F4
 * (the shell only renders tabs whose component exists at that patch). Admin writes are owner-only at
 * the RPC, so a non-owner F&B staff sees a read-only notice rather than the tabs.
 */
export default function FnbAdmin() {
  if (!FEATURES.fnbModule) return <Navigate to="/" replace />;
  return <FnbAdminInner />;
}

function FnbAdminInner() {
  const { t } = useTranslation();
  const { user, loading: authLoading } = useAuth();
  const { clubs, activeClub, setClubId, invalid, access, error: clubError, reload: reloadClubs } = useFnbVenue("admin");
  if (clubError) return <FnbClubReadError message={clubError} onRetry={reloadClubs} />;
  if (access.error) return <FnbClubReadError message={t("fnbVenue.error")} onRetry={() => window.location.reload()} />;
  if (authLoading || access.loading || clubs === null) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-6 space-y-3">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-10 w-full max-w-sm" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (clubs.length === 0) {
    return (
      <div className="container mx-auto max-w-5xl px-4 py-6">
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">
            {t("fnbVenue.empty")}
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!activeClub) return <div className="container mx-auto max-w-xl space-y-3 px-4 py-6">
    <h1 className="text-lg font-semibold">F&amp;B · {t("fnbVenue.admin")}</h1>
    <FnbVenuePicker clubs={clubs} setClubId={setClubId} invalid={invalid} />
  </div>;

  const activeClubName = clubs.find((club) => club.id === activeClub)?.name ?? "VinPoker Club";

  return (
    <div className="container mx-auto max-w-5xl px-4 py-6 space-y-4">
      <div className="vb-masthead vb-work flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">F&amp;B · {t("fnbVenue.admin")}</h1>
          <p className="text-xs text-muted-foreground">{t("fnbVenue.adminHint")}</p>
        </div>
        <FnbVenuePicker clubs={clubs} activeClub={activeClub} setClubId={setClubId} />
      </div>

      <Tabs key={JSON.stringify([user?.id, activeClub])} defaultValue="menu" className="w-full">
        <TabsList className="grid h-auto w-full grid-cols-2 sm:grid-cols-5 gap-1 [&>button]:min-h-11 [&>button]:h-full [&>button]:min-w-0 [&>button]:gap-2 [&>button]:whitespace-normal [&>button]:px-2 [&>button]:text-sm [&>button]:[overflow-wrap:anywhere] [&>button[data-state=active]]:bg-[#841226] [&>button[data-state=active]]:text-white">
          <TabsTrigger value="menu"><BookOpen aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.menu")}</TabsTrigger>
          <TabsTrigger value="category"><LayoutGrid aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.category")}</TabsTrigger>
          {FEATURES.fnbInventory && <TabsTrigger value="ingredient"><Carrot aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.ingredient")}</TabsTrigger>}
          {FEATURES.fnbInventory && <TabsTrigger value="recipe"><CookingPot aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.recipe")}</TabsTrigger>}
          {FEATURES.fnbInventory && <TabsTrigger value="stockin"><PackagePlus aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.stockin")}</TabsTrigger>}
          {FEATURES.fnbInventory && <TabsTrigger value="stocktake"><ClipboardCheck aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.stocktake")}</TabsTrigger>}
          <TabsTrigger value="staff"><Users aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.staff")}</TabsTrigger>
          {FEATURES.fnbTableLink && <TabsTrigger value="report"><ChartColumn aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.report")}</TabsTrigger>}
          {FEATURES.fnbGuestOrder && <TabsTrigger value="qr"><QrCode aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.qr")}</TabsTrigger>}
          <TabsTrigger value="settings"><Settings2 aria-hidden className="size-4 shrink-0" />{t("fnbWorkspace.settings")}</TabsTrigger>
        </TabsList>
        <TabsContent value="menu" className="mt-4">
          <MenuManager clubId={activeClub} clubName={activeClubName} />
        </TabsContent>
        <TabsContent value="category" className="mt-4">
          <CategoryManager clubId={activeClub} />
        </TabsContent>
        {FEATURES.fnbInventory && (
          <TabsContent value="ingredient" className="mt-4"><IngredientManager clubId={activeClub} /></TabsContent>
        )}
        {FEATURES.fnbInventory && (
          <TabsContent value="recipe" className="mt-4"><RecipeEditor clubId={activeClub} /></TabsContent>
        )}
        {FEATURES.fnbInventory && (
          <TabsContent value="stockin" className="mt-4"><StockInForm clubId={activeClub} /></TabsContent>
        )}
        {FEATURES.fnbInventory && (
          <TabsContent value="stocktake" className="mt-4"><StocktakeBoard clubId={activeClub} /></TabsContent>
        )}
        <TabsContent value="staff" className="mt-4">
          <FnbStaffManager clubId={activeClub} />
        </TabsContent>
        {FEATURES.fnbTableLink && (
          <TabsContent value="report" className="mt-4"><FnbReportPanel clubId={activeClub} /></TabsContent>
        )}
        {FEATURES.fnbGuestOrder && (
          <TabsContent value="qr" className="mt-4"><FnbTableQrManager clubId={activeClub} /></TabsContent>
        )}
        <TabsContent value="settings" className="mt-4">
          <FnbSettingsPanel clubId={activeClub} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
