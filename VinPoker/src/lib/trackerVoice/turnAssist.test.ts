import { describe, expect, it } from "vitest";
import { permitsTurnAssist } from "./turnAssist";

const runtime = {
  ok: true, can_mint_session: true, read_only: false, correction_pending: false,
  config: { enabled: true, configured_mode: "assist", server_auto_allowed: true,
    amount_unit_confirmed: true, spoken_amount_unit: 1, correction_state: "ready" },
  active_hand: { hand_id: "h", status: "in_progress", state_version: "v1" },
};

describe("tablet action authorization", () => {
  it("requires an unchanged live hand and version", () => {
    expect(permitsTurnAssist(runtime, "h", "v1")).toBe(true);
    expect(permitsTurnAssist(runtime, "h", "v2")).toBe(false);
    expect(permitsTurnAssist(runtime, "other", "v1")).toBe(false);
  });
  it.each([{ read_only: true }, { can_mint_session: false }, { correction_pending: true }, { active_hand: null }])(
    "blocks stale ownership or pending corrections %j", (change) => {
      expect(permitsTurnAssist({ ...runtime, ...change }, "h", "v1")).toBe(false);
    });
  it.each([{ enabled: false }, { configured_mode: "shadow" }, { configured_mode: "auto" },
    { server_auto_allowed: false }, { spoken_amount_unit: 1000 }, { amount_unit_confirmed: false },
    { correction_state: "correction_pending" }])("blocks incompatible config %j", (change) => {
    expect(permitsTurnAssist({ ...runtime, config: { ...runtime.config, ...change } }, "h", "v1")).toBe(false);
  });
});
