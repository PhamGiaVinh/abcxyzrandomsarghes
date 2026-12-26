import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.each([undefined, "false", "1", "TRUE", "true"])("gates Floor paid-seat review on the exact flag value %s", async value => {
  vi.stubEnv("VITE_FLOOR_PAID_SEAT_REVIEW_V1", value);
  const { FEATURES } = await import("./featureFlags");
  expect(FEATURES.floorPaidSeatReviewV1).toBe(value === "true");
});
