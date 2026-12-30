import {useState} from "react";
import {useTranslation} from "react-i18next";
import {Bookmark, X} from "lucide-react";
import {z} from "zod";
import {Button} from "@/components/ui/button";
import {assertFinanceCalendarRange} from "@/lib/financeSummaryRead";

const view=z.object({
  club:z.string().min(1),range:z.union([z.literal(7),z.literal(30),z.literal("month")]).nullable(),
  from:z.string(),to:z.string()
}).strict().refine(v=>{
  try { assertFinanceCalendarRange(v.from,v.to);return true; } catch {return false}
});
type View=z.infer<typeof view>;
type Props={actor:string;clubs:{id:string;name:string}[];current:View;apply:(v:View)=>void};
const same=(a:View,b:View)=>a.club===b.club && a.range===b.range &&
  (a.range!==null || (a.from===b.from && a.to===b.to));

export function SavedFinanceViews(props:Props) {
  return <Saved key={props.actor} {...props}/>;
}

function Saved({actor,clubs,current,apply}:Props) {
  const {t}=useTranslation();
  const key="vbacker:finance-views:v1:"+actor;
  const [views,setViews]=useState<View[]|null>(()=>{
    try{return z.array(view).parse(JSON.parse(localStorage.getItem(key)??"[]"))}
    catch{return null}
  });
  const allowed=(v:View)=>v.club==="all" || clubs.some(c=>c.id===v.club);
  if(!views)return <p role="status">{t("compare.unavailable")}</p>;
  const update=(next:View[])=>{
    try{localStorage.setItem(key,JSON.stringify(next));setViews(next)}
    catch{setViews(null)}
  };
  const saved=views.some(v=>same(v,current));
  return <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
    <Button variant="outline" className="min-h-11" disabled={saved||!allowed(current)||!view.safeParse(current).success}
      onClick={()=>update([...views,current])}>
      <Bookmark className="mr-2 size-4"/>{t(saved?"compare.saved":"compare.save")}
    </Button>
    {views.filter(allowed).map(v=>{
      const name=v.club==="all"?t("compare.all"):clubs.find(c=>c.id===v.club)!.name;
      const label=name+" · "+(v.range===null?v.from+" – "+v.to:v.range==="month"?t("compare.thisMonth"):t("compare.days",{n:v.range}));
      return <div key={JSON.stringify(v)} className="flex max-w-full items-center rounded-lg border border-border">
        <button className="min-h-11 min-w-0 break-words px-2 text-left" onClick={()=>apply(v)}>{label}</button>
        <button className="flex size-11 shrink-0 items-center justify-center" aria-label={t("compare.remove")+" "+label}
          onClick={()=>update(views.filter(item=>item!==v))}><X className="size-4"/></button>
      </div>;
    })}
  </div>;
}
