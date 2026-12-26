export type FnbPrintCopy={number:number;name:string;destination:string;printer_label:string|null};
export type FnbPrintConfig={actor_id:string;club_id:string;point:string;revision:number;can_configure:boolean;copies:FnbPrintCopy[]};
const record=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
export function validFnbPrintCopies(v:unknown):v is FnbPrintCopy[]{
 return Array.isArray(v)&&v.length>=1&&v.length<=4&&v.every((c,i)=>record(c)&&Object.keys(c).length===4
  &&c.number===i+1&&typeof c.name==='string'&&c.name.trim().length>=1&&c.name.trim().length<=60
  &&typeof c.destination==='string'&&c.destination.trim().length>=1&&c.destination.trim().length<=80
  &&(c.printer_label===null||typeof c.printer_label==='string'&&c.printer_label.trim().length>=1&&c.printer_label.trim().length<=120));
}
export function parseFnbPrintConfig(v:unknown,actor:string,club:string,point:string):FnbPrintConfig{
 if(!record(v)||v.actor_id!==actor||v.club_id!==club||v.point!==point||typeof v.can_configure!=='boolean'
  ||typeof v.revision!=='number'||!Number.isSafeInteger(v.revision)||v.revision<0
  ||!(v.revision===0?Array.isArray(v.copies)&&v.copies.length===0:validFnbPrintCopies(v.copies)))throw Error('fnbPrintConfig.loadError');
 return v as FnbPrintConfig;
}
