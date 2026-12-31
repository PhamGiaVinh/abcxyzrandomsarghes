import { expect, it } from "vitest";
import i18n from "./index";

const keys = [
  "login.codeMissing", "login.codeFailed", "login.code", "login.codePlaceholder", "login.codeSubmit",
  "login.codeHint", "login.usePassword", "login.useCode", "account.pushOptIn.title", "account.pushOptIn.enable",
  "account.pushOptIn.denied", "account.pushOptIn.subtitle", "onboarding.codeMissing", "onboarding.codeFailed",
  "onboarding.linkOk", "onboarding.claimTitle", "onboarding.linkNow", "onboarding.staffTitle",
  "careers.apply.submit", "careers.hr.title", "careers.applications.empty", "careers.training.empty",
  ...["opportunities", "applications", "training"].map(tab => "careers.tabs." + tab),
  ...["applied", "screening", "interview", "offered", "hired", "rejected"].map(status => "careers.appStatus." + status),
  ...["scheduled", "done", "cancelled"].map(status => "careers.sessionStatus." + status),
  ...["draft", "published", "confirmed", "checked_in", "closed", "cancelled", "no_show"].map(status => "shift.status." + status),
];

it.each(["vi", "en", "zh-CN", "ja", "ko", "th"])("resolves dealer access, careers and shift states locally in %s", language => {
  const local = (key: string) => i18n.getResource(language, "translation", "dealer." + key);
  expect(keys.filter(key => !local(key)?.trim())).toEqual([]);
  expect(local("login.codeHint")).toContain("/code");
  expect(local("onboarding.codeHint")).toContain("/setup");
  expect(local("careers.applications.appliedOn")).toContain("{{date}}");
  expect(i18n.getFixedT(language)("dealer.careers.applications.appliedOn", { date: "31/12" })).toContain("31/12");
  if (language !== "en") {
    for (const key of ["careers.title", "day.title", "notLinked.title", "day.noShifts"]) {
      expect(local(key)).not.toBe(i18n.getResource("en", "translation", "dealer." + key));
    }
  }
});
