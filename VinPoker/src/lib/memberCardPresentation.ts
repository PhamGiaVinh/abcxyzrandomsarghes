// Same per-device, per-club configuration used by the existing cashier card screen.
export const DEFAULT_RULES=[
 'Xuất trình thẻ khi vào CLB.',
 'Không cho mượn hoặc chuyển nhượng thẻ.',
 'Báo mất trong 24h để được cấp lại.',
 'Tuân thủ nội quy và hướng dẫn của CLB.',
].join('\n');
export const backStorageKey=(clubId:string)=>`cashier:card-back:${clubId}`;
export const designStorageKey=(clubId:string)=>`cashier:card-design:${clubId}`;
export type BackCfg={rules:string;hotline:string;address:string};
export type DesignCfg={frontUrl?:string|null;backUrl?:string|null};
export function loadBackCfg(clubId:string,fallbackAddress?:string|null):BackCfg{
 try{const raw=localStorage.getItem(backStorageKey(clubId));if(raw)return JSON.parse(raw) as BackCfg;}catch{/* Existing fallback. */}
 return{rules:DEFAULT_RULES,hotline:'',address:fallbackAddress??''};
}
export function loadDesignCfg(clubId:string):DesignCfg{
 try{const raw=localStorage.getItem(designStorageKey(clubId));if(raw)return JSON.parse(raw) as DesignCfg;}catch{/* Existing fallback. */}
 return{};
}
