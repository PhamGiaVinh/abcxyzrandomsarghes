import {useTranslation} from 'react-i18next';
import type {BuyinFundingSnapshot} from './buyinIntentContract';

/** Same server facts in the app and the print-safe receipt; no local balances. */
export function BuyinFundingSummary({funding}:{funding:BuyinFundingSnapshot}){
 const {t}=useTranslation();
 const rows:[string,number][]=[['fundingReceived',funding.received],['fundingApplied',funding.applied]];
 if(funding.unallocated>0)rows.push(['fundingSurplus',funding.unallocated]);
 if(funding.returned_unallocated_amount>0)rows.push(['fundingReturned',funding.returned_unallocated_amount]);
 if(funding.refunded_amount>0)rows.push(['fundingRefunded',funding.refunded_amount]);
 rows.push(['fundingHeld',funding.net_received]);
 return <div style={{marginTop:12,paddingTop:10,borderTop:'1px solid currentColor'}}>
  <dl style={{margin:0}}>{rows.map(([label,value])=><div key={label} style={{display:'flex',justifyContent:'space-between',gap:12,padding:'5px 0',fontSize:12,lineHeight:1.4}}>
   <dt>{t('tournamentRegister.'+label)}</dt><dd style={{margin:0,fontWeight:600,textAlign:'right',whiteSpace:'nowrap'}}>{new Intl.NumberFormat('vi-VN').format(value)} VND</dd>
  </div>)}</dl>
  <p style={{margin:'8px 0 0',fontSize:11,lineHeight:1.4}}>{t('tournamentRegister.fundingHistoryNote')}</p>
 </div>;
}
