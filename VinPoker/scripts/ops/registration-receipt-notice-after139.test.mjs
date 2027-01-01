import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = name => readFileSync(
  new URL("../../supabase/pending-migrations/" + name, import.meta.url), "utf8"
).replaceAll("\r", "").trimEnd();

test("post-139 notice variant keeps the receipt capture and delivery contract", () => {
  const original = read("20261208010000_registration_receipt_notice_v1.sql");
  const candidate = read("20261230093500_registration_receipt_notice_after_139_v1.sql");
  const split = "CREATE TABLE private.registration_notice_settings_v1(";
  assert.ok(original.includes(split));
  assert.equal(candidate.slice(candidate.indexOf(split)), original.slice(original.indexOf(split)));
  const guard = candidate.slice(0, candidate.indexOf(split));
  assert.match(guard, /confirm_registration_and_assign_seat\(uuid,uuid,text\).*733e94cb700aae49d1b44780bbe87161/);
  assert.match(guard, /cashier_try_seat_paid_v1\(uuid,uuid\).*3dbd9d075dbd632fa9f508e04be0cb27/);
  assert.doesNotMatch(guard, /86e53f9bc81b77e30e8c549c27acaa0f/);
  assert.ok(guard.includes(original.slice(original.indexOf("  IF to_regclass("), original.indexOf(split))));
});
