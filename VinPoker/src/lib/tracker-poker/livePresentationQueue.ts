export interface LivePresentationSnapshot {
  handId: string | null;
  actionKeys: string[];
  blindCount: number;
  blindsReady: boolean;
  seatCount: number;
  inProgress: boolean;
  present: (actionCount: number, dealing: boolean) => void;
  deal: () => void;
}

// Keep a ten-seat deal under a second including the three forced posts.
// The same speed drives both the flying cards and their arrival at each seat.
export const LIVE_TABLE_PACE = { postMs: 40, dealSpeed: 5, foldSpeed: 3, actionMs: 180, burstMs: 95 };

/** Serializes already-recorded actions. A fresh viewer starts at the current snapshot. */
export function createLivePresentationQueue(pace = { postMs: 700, dealSpeed: 1, actionMs: 700, burstMs: 700 }) {
  let initialized = false;
  let handId: string | null = null;
  let actionKeys: string[] = [];
  let dealt = true;
  let tasks: Array<() => number> = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let frame: number | null = null;
  let latest: LivePresentationSnapshot | null = null;

  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    if (frame !== null) cancelAnimationFrame(frame);
    frame = null;
    timer = null;
    tasks = [];
  };
  const drain = () => {
    const task = tasks.shift();
    if (!task) {
      timer = null;
      latest?.present(latest.actionKeys.length, !dealt);
      return;
    }
    const delay = task();
    // Let the current action reach a frame before advancing. Keep the original
    // deadline on healthy devices, but don't replay several overdue timers in one paint.
    if (typeof requestAnimationFrame === "function" && !document.hidden) {
      const due = performance.now() + delay;
      frame = requestAnimationFrame(() => {
        frame = null;
        timer = setTimeout(drain, Math.max(16, due - performance.now()));
      });
    } else {
      timer = setTimeout(drain, delay);
    }
  };
  const submit = (snapshot: LivePresentationSnapshot) => {
    const newHand = handId !== snapshot.handId;
    const rewritten = !newHand && actionKeys.some((key, index) => snapshot.actionKeys[index] !== key);
    if (!initialized || rewritten || !snapshot.handId) {
      clear();
      initialized = true;
      handId = snapshot.handId;
      actionKeys = [...snapshot.actionKeys];
      dealt = true;
      latest = snapshot;
      snapshot.present(actionKeys.length, false);
      return;
    }
    if (newHand) {
      clear();
      actionKeys = [];
      dealt = !snapshot.inProgress;
      handId = snapshot.handId;
      snapshot.present(0, !dealt);
    }
    latest = snapshot;
    for (let count = actionKeys.length + 1; count <= snapshot.actionKeys.length; count++) {
      if (!dealt && count > snapshot.blindCount) {
        tasks.push(() => {
          snapshot.present(snapshot.blindCount, false);
          snapshot.deal();
          return (snapshot.seatCount * 400 + 300) / pace.dealSpeed;
        });
        dealt = true;
      }
      const hideCards = !dealt;
      tasks.push(() => {
        snapshot.present(count, hideCards);
        if (count <= snapshot.blindCount) return pace.postMs;
        return tasks.length > 0 ? pace.burstMs : pace.actionMs;
      });
    }
    actionKeys = [...snapshot.actionKeys];
    if (!dealt && snapshot.blindsReady && snapshot.actionKeys.length === snapshot.blindCount) {
      tasks.push(() => {
        snapshot.present(snapshot.blindCount, false);
        snapshot.deal();
        return (snapshot.seatCount * 400 + 300) / pace.dealSpeed;
      });
      dealt = true;
    }
    if (timer === null && frame === null) drain();
  };
  return {
    submit,
    reset() {
      clear();
      initialized = false;
      latest = null;
      handId = null;
      actionKeys = [];
      dealt = true;
    },
  };
}
