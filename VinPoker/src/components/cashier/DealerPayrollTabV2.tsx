import { useTranslation } from "react-i18next";
import { PayrollClubGate } from "./PayrollClubGate";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CalendarRange, Clock, Eye } from "lucide-react";
import DealerPayrollTab from "@/components/cashier/DealerPayrollTab";
import DealerPtWageTab from "@/components/cashier/DealerPtWageTab";
type ClubRow = { id: string; name: string };

interface Props {
  clubIds: string[];
  clubs: ClubRow[];
}

export default function DealerPayrollTabV2({ clubIds, clubs }: Props) {
  const { t } = useTranslation();
  const [sub, setSub] = useState("hourly");
  return (
    <PayrollClubGate clubIds={clubIds} clubs={clubs}>
      {club => <Tabs value={sub} onValueChange={setSub} className="w-full">
        <TabsList className="grid w-full grid-cols-2 h-auto mb-3">
          <TabsTrigger className="h-auto min-h-11 whitespace-normal" value="month"><CalendarRange className="w-4 h-4 mr-1" /> {t("ptWage.monthlyTab")}</TabsTrigger>
          <TabsTrigger className="h-auto min-h-11 whitespace-normal" value="hourly"><Clock className="w-4 h-4 mr-1" /> {t("ptWage.hourlyTab")}</TabsTrigger>
        </TabsList>
        <TabsContent value="month">
          <DealerPayrollTab clubIds={[club.id]} clubs={[club]} />
        </TabsContent>
        <TabsContent value="hourly">
          <div className="mb-3 flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-foreground">
            <Eye className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
            <div>
              <div className="font-semibold">{t("ptWage.follow")}</div>
              <div className="mt-0.5 text-muted-foreground">
                {t("ptWage.notice")}
              </div>
            </div>
          </div>
          <DealerPtWageTab clubIds={[club.id]} clubs={[club]} readOnly />
        </TabsContent>
      </Tabs>}
    </PayrollClubGate>
  );
}
