import { expect, it } from "vitest";
import i18n from "./index";

const labels = [
  "dealer.pref.early", "dealer.pref.late", "dealer.pref.flexible", "dealer.pref.title", "dealer.pref.hint",
  "dealer.club.switch", "dealer.club.label", "dealer.club.linkedTitle", "dealer.club.active", "dealer.club.switchTo",
  "dealer.onboarding.claimEntry", "dealer.onboarding.staffEntry",
  "dealer.toast.noClub", "dealer.toast.availabilitySaved", "dealer.toast.failed", "dealer.toast.leaveRequested",
  "chatInbox.unarchiveUnknown", "tournamentLive.tvDisplays.tab",
];

it.each(["vi", "en", "zh-CN", "ja", "ko", "th"])("provides local portal labels without Vietnamese fallback in %s", language => {
  const local = (key: string) => i18n.getResource(language, "translation", key);
  expect(labels.filter(key => !local(key)?.trim())).toEqual([]);
  if (language !== "vi") {
    expect(labels.filter(key => local(key) === i18n.getResource("vi", "translation", key))).toEqual([]);
  }
});

it.each(["zh-CN", "ja", "ko", "th"])("localizes all dealer account fields in %s", language => {
  const fields = ["title", "tier", "club", "region", "role", "verified", "language", "signOut"];
  for (const field of fields) {
    const key = "dealer.account." + field;
    expect(i18n.getResource(language, "translation", key), key).toBeTruthy();
    expect(i18n.getResource(language, "translation", key), key).not.toEqual(i18n.getResource("en", "translation", key));
  }
});

it.each(["vi", "en", "zh-CN", "ja", "ko", "th"])("renders the dealer tier in %s", language => {
  const label = i18n.getFixedT(language)("dealer.account.tierValue", { tier: 3 });
  expect(label).toContain("3");
  expect(label).not.toContain("{{");
});
