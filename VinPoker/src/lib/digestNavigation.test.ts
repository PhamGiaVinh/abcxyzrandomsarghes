import {expect,it} from "vitest";
import {digestLoginUrl,digestReturnTarget,digestSourceRevision} from "./digestNavigation";

const query="club=92000000-0000-4000-8000-000000000001&date=2026-12-01&supportRevision=4";
it.each(["reopen-7","club-review","backlog","seat-waiting","case-open","case-verified","case-staff","case-unknown","orders","seat-review","served","model-costs","lookups","support","work","food-bot","food-staff","seat-paid","seat-bot","seat-seated","seat-history","seat-refunded","seat-closed","bot-entries","ratings","invitations","campaign"])("Telegram shortcut keeps %s across login",group=>{
  const scope=query+"&supportGroup="+group;
  const next=new URL(digestLoginUrl(new URLSearchParams(scope)),"https://example.org").searchParams.get("next");
  expect(digestReturnTarget(next)).toBe("/club/admin/daily-digest?"+scope);
});
it.each([query+"&supportGroup=unknown",query+"&supportGroup=backlog&supportGroup=backlog",
  "supportGroup=seat-waiting"])("Telegram shortcut rejects invalid scope %s",scope=>{
  expect(digestSourceRevision(new URLSearchParams(scope))).toBeNull();
  expect(digestReturnTarget("/club/admin/daily-digest?"+scope)).toBeNull();
});
