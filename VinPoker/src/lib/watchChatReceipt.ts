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
