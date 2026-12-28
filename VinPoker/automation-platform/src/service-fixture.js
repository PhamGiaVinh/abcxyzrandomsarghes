import { loadFixtureDefinition } from "./fixtures.js";

// Offline replay only. Both clubs intentionally reuse the same local identifiers.
export function createServiceFixture(now = Date.now) {
  const { clubs } = loadFixtureDefinition();
  if (clubs.length !== 2 || new Set(clubs.map(c => c.club_id)).size !== 2) {
    throw new Error("expected two distinct fixture clubs");
  }
  return clubs.map(({ club_id: clubId }) => {
    const ledger = new Map();
    const due = 1_000_000;

    function record(type, id, payload) {
      if (typeof id !== "string" || !id.trim()) throw new Error("missing id");
      const key = type + "/" + id;
      const previous = ledger.get(key);
      if (previous) {
        if (JSON.stringify(previous.payload) !== JSON.stringify(payload)) throw new Error("event conflict");
        return previous;
      }
      const event = Object.freeze({
        clubId, type, id, occurredAt: new Date(now()).toISOString(),
        payload: Object.freeze(payload),
      });
      ledger.set(key, event);
      return event;
    }

    const events = () => Array.from(ledger.values());
    return {
      clubId, events,
      receive(id, amount) {
        if (!Number.isSafeInteger(amount) || amount <= 0 || amount > due) throw new Error("invalid applied amount");
        if (!ledger.has("payment/" + id) && amount > due - (this.status().received ?? 0)) {
          throw new Error("exceeds outstanding amount");
        }
        return record("payment", id, { registrationId: "reg1", amount });
      },
      status() {
        const payments = events().filter(e => e.type === "payment");
        const received = payments.length ? payments.reduce((sum,e) => sum + e.payload.amount, 0) : null;
        const payment = received === null ? "unverified" : received === due ? "paid_waiting_seat" : "partial";
        return { registration: "pending", payment, received, seat: null };
      },
      deliver(id, recipient, outcome) {
        if (!["group", "guest1", "guest2"].includes(recipient) || !["sent", "failed", "unknown"].includes(outcome)) {
          throw new Error("invalid fixture delivery");
        }
        return record("delivery", id, { recipient, outcome });
      },
      reach() {
        return new Set(events()
          .filter(e => e.type === "delivery" && e.payload.outcome === "sent" && e.payload.recipient !== "group")
          .map(e => e.payload.recipient)).size;
      },
    };
  });
}
