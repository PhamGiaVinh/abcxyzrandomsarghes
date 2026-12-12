import { calculateSpectatorEquity, type EquityInput } from './spectatorEquity';
self.onmessage = (event: MessageEvent<{ key: string; input: EquityInput }>) => {
  try { self.postMessage({ key:event.data.key, result:calculateSpectatorEquity(event.data.input) }); }
  catch { self.postMessage({ key:event.data.key, error:true }); }
};
