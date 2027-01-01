import { afterEach, describe, expect, it, vi } from "vitest";
import { isOneSignalBlocked } from "./onesignal";

describe("OneSignal environment policy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ["127.0.0.1", false, true],
    ["localhost", false, true],
    ["id-preview--example.test", false, true],
    ["preview.lovableproject.com", false, true],
    ["vinpoker.vercel.app", true, true],
    ["vinpoker.vercel.app", false, false],
  ] as const)("checks %s (embedded=%s)", (hostname, embedded, blocked) => {
    const self = {};
    vi.stubGlobal("window", { self, top: embedded ? {} : self, location: { hostname } });
    expect(isOneSignalBlocked()).toBe(blocked);
  });
});
