import { useTranslation } from "react-i18next";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type Props = {
  clubs: { id: string; name?: string | null }[];
  activeClub?: string;
  setClubId: (id: string) => void;
  invalid?: boolean;
};

export function FnbVenuePicker({ clubs, activeClub, setClubId, invalid }: Props) {
  const { t } = useTranslation();
  if (clubs.length === 1 && activeClub === clubs[0].id) {
    return <p className="max-w-full break-words text-sm font-medium">{clubs[0].name || activeClub}</p>;
  }
  return (
    <div className="w-full max-w-sm space-y-1">
      <label htmlFor="fnb-club" className="block text-xs text-muted-foreground">{t("fnbVenue.club")}</label>
      <Select value={activeClub ?? ""} onValueChange={setClubId}>
        <SelectTrigger id="fnb-club" className="min-h-11 bg-card text-foreground">
          <SelectValue placeholder={t("fnbVenue.choose")} />
        </SelectTrigger>
        <SelectContent>
          {clubs.map(c => <SelectItem key={c.id} value={c.id}>{c.name || c.id}</SelectItem>)}
        </SelectContent>
      </Select>
      {invalid && <p role="status" className="text-sm text-muted-foreground">{t("fnbVenue.unavailable")}</p>}
    </div>
  );
}
