import { ArrowUpRight, Building2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { BackButton } from "./BackButton";

type Props = {
  changed: boolean;
  clubs: { id: string; name: string; clubId: string }[];
  select: (id: string) => void;
};

export function ClubMembershipPicker({ changed, clubs, select }: Props) {
  const { t } = useTranslation();
  return (
    <main className="mx-auto max-w-md px-4 py-6 pt-[calc(1.5rem+env(safe-area-inset-top))]">
      <BackButton to="/" label={t("membershipPicker.back")} />
      <h1 className="mt-6 font-display text-2xl font-bold">{t("membershipPicker.title")}</h1>
      <p className="mt-2 text-sm leading-relaxed text-muted-foreground" role="status">
        {t(changed ? "membershipPicker.changed" : "membershipPicker.prompt")}
      </p>
      <ul className="mt-6 space-y-3">
        {clubs.map(({ id, name, clubId }) => (
          <li key={id}>
            <button type="button" onClick={() => select(id)}
              className="flex min-h-16 w-full items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left hover:border-primary focus-visible:ring-2 focus-visible:ring-primary">
              <Building2 aria-hidden className="size-5 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 font-semibold [overflow-wrap:anywhere]">
                {name || t("membershipPicker.unnamed")}
                {(!name || clubs.some(other => other.id !== id && other.name === name)) && (
                  <span className="block text-xs font-normal text-muted-foreground">{clubId}</span>
                )}
              </span>
              <ArrowUpRight aria-hidden className="size-4 shrink-0 text-primary" />
            </button>
          </li>
        ))}
      </ul>
    </main>
  );
}
