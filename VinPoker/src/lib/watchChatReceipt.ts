type Receipt = { error: {code?: string} | null; status?: number };

// A zero-area edge contact can be "intersecting". Require a readable portion
// of the timestamp, or of the loaded photo itself, inside the thread.
export function watchChatReceipt(
  root: HTMLElement, node: HTMLElement, photo: boolean,
  ready: () => boolean,
  save: (signal: AbortSignal) => PromiseLike<Receipt>,
  confirmed?: () => void,
) {
  const threshold = photo ? 0.25 : 0.5;
  let visible = false;
  let finished = false;
  let flight: AbortController | undefined;
  let deadline: number | undefined;
  let retry: number | undefined;
  const eligible = () => !finished && visible && node.isConnected && root.contains(node)
    && navigator.onLine && document.visibilityState === "visible" && ready();

  const mark = async () => {
    if (flight || retry !== undefined || !eligible()) return;
    const controller = new AbortController();
    flight = controller;
    deadline = window.setTimeout(() => controller.abort(), 10_000);
    try {
      const { error, status } = await save(controller.signal);
      if (finished) return;
      const permanent = status !== undefined && status >= 400 && status < 500 && status !== 408 && status !== 429;
      if (permanent || error?.code === "42501") {
        finished = true;
      } else if (!error) {
        finished = true;
        confirmed?.();
        window.dispatchEvent(new Event("chat-receipt"));
      }
    } catch {
      // Network failures can be retried with the same monotonic read filter.
    } finally {
      window.clearTimeout(deadline);
      flight = undefined;
      if (eligible()) {
        retry = window.setTimeout(() => {
          retry = undefined;
          void mark();
        }, 15_000);
      }
    }
  };
  const observer = new IntersectionObserver(entries => {
    const entry = entries.at(-1);
    visible = entry?.isIntersecting === true && entry.intersectionRatio >= threshold;
    if (visible) void mark();
  }, { root, threshold });
  observer.observe(node);
  const reset = () => {
    visible = false;
    observer.disconnect();
    if (!finished && document.visibilityState === "visible") observer.observe(node);
  };
  document.addEventListener("visibilitychange", reset);
  return () => {
    finished = true;
    document.removeEventListener("visibilitychange", reset);
    observer.disconnect();
    window.clearTimeout(retry);
    window.clearTimeout(deadline);
    flight?.abort();
  };
}

/** Observe the last visible incoming row after scrolling settles. A thumbnail
 * becomes eligible only when its current URL has actually loaded. */
export function watchVisibleReceipts(
  root:HTMLElement, ready:(stamp:string)=>boolean,
  save:(stamp:string,signal:AbortSignal)=>PromiseLike<Receipt>,
  confirmed:(stamp:string)=>void,
){
  const visible=new Set<Element>();
  const watched=new Set<HTMLElement>();
  let stop:(()=>void)|undefined;
  let timer:number|undefined;
  let active=true;
  const latest=()=>{
    const nodes=root.querySelectorAll<HTMLElement>("[data-chat-receipt], [data-chat-photo] img[data-chat-loaded]");
    for(let i=nodes.length-1;i>=0;i--){
      const node=nodes[i];
      if(!visible.has(node))continue;
      const stamp=node.dataset.chatReceipt??node.closest<HTMLElement>("[data-chat-photo]")?.dataset.chatPhoto;
      if(!stamp||!Number.isFinite(Date.parse(stamp)))continue;
      stop?.();
      stop=watchChatReceipt(root,node,node.tagName==="IMG",()=>ready(stamp)&&root.contains(node)&&(node.tagName!=="IMG"||node.hasAttribute("data-chat-loaded")),signal=>save(stamp,signal),()=>confirmed(stamp));
      break;
    }
  };
  const observer=new IntersectionObserver(entries=>{
    if(!active)return;
    for(const e of entries){
      const threshold=e.target.tagName==="IMG"?0.25:0.5;
      if(e.isIntersecting&&e.intersectionRatio>=threshold)visible.add(e.target);
      else visible.delete(e.target);
    }
    window.clearTimeout(timer);
    if(visible.size)timer=window.setTimeout(latest,220);
  },{threshold:[0.25,0.5]});
  function reconcile(){
    for(const node of watched){
      if(root.contains(node)&&(node.tagName!=="IMG"||node.hasAttribute("data-chat-loaded")))continue;
      observer.unobserve(node);
      visible.delete(node);
      watched.delete(node);
    }
    root.querySelectorAll<HTMLElement>("[data-chat-receipt], [data-chat-photo] img[data-chat-loaded]").forEach(node=>{
      if(watched.has(node))return;
      watched.add(node);
      observer.observe(node);
    });
  }
  const images=new MutationObserver(reconcile);
  if(root.querySelector("[data-chat-photo]")){
    images.observe(root,{attributes:true,attributeFilter:["data-chat-loaded"],childList:true,subtree:true});
  }
  reconcile();
  return ()=>{active=false;window.clearTimeout(timer);images.disconnect();observer.disconnect();stop?.()};
}
