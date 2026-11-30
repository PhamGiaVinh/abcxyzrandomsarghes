/** A timed-out write is unknown, never failed or safe to recreate with a new ID. */
export async function waitForPublicationReceipt<T>(response:PromiseLike<T>):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([Promise.resolve(response),new Promise<never>((_,reject)=>{timer=setTimeout(()=>reject(new Error('publication_receipt_unknown')),10000);})]);}
 finally{clearTimeout(timer);}
}
