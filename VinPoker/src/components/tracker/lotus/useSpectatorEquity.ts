import { useEffect, useState } from 'react';
import { equityKey, type EquityInput, type EquityResult } from '@/lib/poker/spectatorEquity';

const cache = new Map<string, EquityResult>();
export function useSpectatorEquity(input: EquityInput | null) {
  let key: string | null = null;
  try { key = input ? equityKey(input) : null; } catch { /* Invalid public cards keep odds hidden. */ }
  const [answer,setAnswer] = useState<{key:string; result:EquityResult} | null>(null);
  useEffect(() => {
    if (!key || !input || cache.has(key) || typeof Worker === 'undefined') return;
    const worker = new Worker(new URL('../../../lib/poker/equity.worker.ts', import.meta.url), {type:'module'});
    worker.onmessage = event => {
      if (event.data.key !== key) return;
      if (!event.data.result) {setAnswer({key,result:{approximate:false,rows:[]}});return;}
      if (cache.size >= 64) cache.delete(cache.keys().next().value!);
      cache.set(key,event.data.result);
      setAnswer({key,result:event.data.result});
    };
    worker.onerror=()=>setAnswer({key,result:{approximate:false,rows:[]}});
    worker.postMessage({key,input});
    return () => worker.terminate();
    // key contains every relevant input, including ownership and known dead cards.
  },[key]);
  return key ? cache.get(key) ?? (answer?.key === key ? answer.result : null) : null;
}
