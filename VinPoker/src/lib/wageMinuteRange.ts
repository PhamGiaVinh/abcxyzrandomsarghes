import {financeBusinessToday} from './financeSummaryRead';
/** Stable month identity; the server caps recognition at its statement time. */
export function wageMonthRange(from:string):{from:string;to:string}{
 const start=new Date(from),day=financeBusinessToday(start),month=day.slice(0,7);
 if(!Number.isFinite(start.getTime())||day.slice(-2)!=='01'||start.getTime()!==Date.parse(month+'-01T00:00:00+07:00')){
  throw Error('WAGE_MONTH_RANGE_INVALID');
 }
 const [year,number]=month.split('-').map(Number),last=new Date(Date.UTC(year,number,0)).getUTCDate();
 return{from,to:month+'-'+String(last).padStart(2,'0')+'T23:59:59.999999+07:00'};
}
