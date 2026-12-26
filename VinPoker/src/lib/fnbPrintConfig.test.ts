import {expect,it} from 'vitest';
import {parseFnbPrintConfig,validFnbPrintCopies} from './fnbPrintConfig';
const copy={number:1,name:'Khách',destination:'Quầy',printer_label:null};
it('accepts only ordered numbered copies and valid routing labels',()=>{
 expect(validFnbPrintCopies([copy])).toBe(true);
 for(const value of [[],[copy,copy],[{...copy,number:2}],[{...copy,extra:true}],[{...copy,name:' '}],[{...copy,printer_label:5}],Array(5).fill(copy)])expect(validFnbPrintCopies(value)).toBe(false);
});
it('binds reads to actor, club and point and distinguishes missing from malformed',()=>{
 const config={actor_id:'owner',club_id:'club',point:'counter',revision:1,can_configure:true,copies:[copy]};
 expect(parseFnbPrintConfig({...config,revision:0,copies:[]},'owner','club','counter').revision).toBe(0);
 for(const patch of [{actor_id:'other'},{club_id:'foreign'},{point:'kitchen'},{revision:-1},{revision:0},{copies:[]},{can_configure:'yes'}])expect(()=>parseFnbPrintConfig({...config,...patch},'owner','club','counter')).toThrow();
});
