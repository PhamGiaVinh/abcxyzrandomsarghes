import {History, Radio} from "lucide-react";
import {Link} from "react-router-dom";
import {useTranslation} from "react-i18next";

type Props={archive?:boolean;canBrowse:boolean;tournament:string|null};

export function TrackerSwitch({archive=false,canBrowse,tournament}:Props){
  const {t}=useTranslation();
  const query=tournament?"?"+new URLSearchParams({t:tournament}).toString():"";
  const items=[
    {to:"/tracker",icon:Radio,label:"Live Tracker",active:!archive},
    {to:"/tracker/history",icon:History,label:t("trackerSwitch.archive"),active:archive}
  ];
  return <nav aria-label="Tracker" className="flex w-full flex-wrap gap-1 rounded-xl border border-[#b58458]/40 bg-card p-1 sm:w-fit">
    {items.filter(item=>canBrowse||item.active).map(({to,icon:Icon,label,active})=>{
      const content=<><Icon className="size-4 shrink-0" aria-hidden/>{label}</>;
      const style="flex min-h-11 flex-auto items-center justify-center gap-2 rounded-lg px-3 py-2 text-center text-sm font-semibold";
      return active
        ? <span key={to} aria-current="page" className={style+" bg-[#92122a] text-[#fff1d4]"}>{content}</span>
        : <Link key={to} className={style+" text-foreground hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"} to={to+query}>{content}</Link>;
    })}
  </nav>;
}
