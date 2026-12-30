import { useOperationalCapabilities } from "@/hooks/useOperationalCapabilities";
import { Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { RouteLoader } from "@/components/RouteLoader";
import { FEATURES } from "@/lib/featureFlags";
import { useAuth } from "@/hooks/useAuth";
import { MarketingManager } from "@/components/marketing/MarketingManager";

const Marketing = () => {
  const { t } = useTranslation();
  const { user, loading, authError } = useAuth();

  const access = useOperationalCapabilities();
  if (loading || access.loading) return <RouteLoader />;
  if (authError || access.error) return <p role="alert" className="p-6">{t("marketing.accessError")}</p>;
  if (!access.allows("marketing")) return <Navigate to="/" replace />;

  return (
    <div className="container mx-auto max-w-5xl px-4 py-6">
      <header className="vb-masthead vb-work mb-4">
        <h1 className="mb-1 font-display text-xl text-foreground">{t("marketing.title")}</h1>
        <p className="text-sm text-muted-foreground">{t("marketing.subtitle")}</p>
      </header>
      <MarketingManager key={user?.id} hasFacet={access.hasFacet} />
    </div>
  );
};

// Flag-gated default export (mirrors ChipOpsInventory). While marketingModule is OFF the route
// redirects, so the screen never mounts until the feature is enabled.
export default FEATURES.marketingModule ? Marketing : (() => <Navigate to="/" replace />);
