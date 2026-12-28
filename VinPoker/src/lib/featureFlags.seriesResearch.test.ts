import { afterEach, describe, expect, it, vi } from "vitest";
import { isSeriesProspectiveResearchEnabled } from "./featureFlags";

afterEach(() => vi.unstubAllEnvs());

describe("prospective Series research build gate", () => {
  it("requires matching explicit environments and rejects partial or truthy values", () => {
    expect(isSeriesProspectiveResearchEnabled("preview", "preview")).toBe(true);
    expect(isSeriesProspectiveResearchEnabled("production", "production")).toBe(true);
    for (const [flag, environment] of [
      [undefined, undefined], [null, null], [true, true], ["true", "true"],
      ["1", "preview"], ["preview", undefined], [undefined, "preview"],
      ["preview", "production"], ["production", "preview"],
      ["PREVIEW", "preview"], [" preview", "preview"], ["false", "production"],
    ]) expect(isSeriesProspectiveResearchEnabled(flag, environment)).toBe(false);
  });

  it("defaults OFF and returns OFF when the explicit TEST build configuration is removed", () => {
    vi.stubEnv("VITE_SERIES_PROSPECTIVE_RESEARCH_COHORT_V1", "");
    vi.stubEnv("VITE_SERIES_RESEARCH_ENV", "");
    expect(isSeriesProspectiveResearchEnabled()).toBe(false);
    vi.stubEnv("VITE_SERIES_PROSPECTIVE_RESEARCH_COHORT_V1", "preview");
    vi.stubEnv("VITE_SERIES_RESEARCH_ENV", "preview");
    expect(isSeriesProspectiveResearchEnabled()).toBe(true);
    vi.stubEnv("VITE_SERIES_PROSPECTIVE_RESEARCH_COHORT_V1", "");
    expect(isSeriesProspectiveResearchEnabled()).toBe(false);
  });
});
