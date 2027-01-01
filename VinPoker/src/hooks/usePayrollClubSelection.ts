import { useLayoutEffect, useState } from "react";

// Only a sole club at entry is unambiguous. A later removal, even through an
// empty roster, cannot silently redirect payroll to another club.
export function usePayrollClubSelection<T extends {id: string}>(scope: string, clubs: T[]) {
  const [choice, setChoice] = useState<{scope: string; id: string; removed: boolean}>();
  const current = choice?.scope === scope ? choice : undefined;
  const id = current ? current.id : clubs.length === 1 ? clubs[0].id : "";
  const selected = clubs.find(club => club.id === id);
  const removed = current?.removed || (!!current?.id && !selected);
  useLayoutEffect(() => {
    if (!current) {
      setChoice(clubs.length ? {scope, id, removed: false} : undefined);
    } else if (current.id && !selected) {
      setChoice({scope, id: "", removed: true});
    }
  }, [scope, current, id, selected, clubs.length]);
  const choose = (next: string) => {
    if (clubs.some(club => club.id === next)) setChoice({scope, id: next, removed: false});
  };
  return {selected, choose, removed};
}
