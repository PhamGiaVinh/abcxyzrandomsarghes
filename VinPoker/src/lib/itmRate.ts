export function itmRate(hits:number,total:number):string {
 return total>0 ? Number((100*hits/total).toFixed(1))+'%' : '—'
}
