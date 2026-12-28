import test from "node:test";
import assert from "node:assert/strict";
import { createServiceFixture } from "../src/service-fixture.js";

test("paid pending registration never requests another transfer", () => {
  const [a,b] = createServiceFixture();
  assert.equal(a.status().payment, "unverified");
  a.receive("p1", 400000);
  assert.equal(a.status().payment, "partial");
  a.receive("p2", 600000);
  a.receive("p2", 600000);
  assert.deepEqual(a.status(), { registration: "pending", payment: "paid_waiting_seat", received: 1000000, seat: null });
  assert.equal(b.status().received, null);
  assert.throws(() => a.receive("p2", 1), /conflict/);
  assert.equal(a.events().length, 2);
});

test("recipient reach excludes groups, errors, duplicates and the other club", () => {
  const [a,b] = createServiceFixture();
  a.deliver("d1", "group", "sent");
  a.deliver("d2", "guest1", "failed");
  assert.equal(a.reach(), 0);
  a.deliver("d3", "guest1", "sent");
  a.deliver("d3", "guest1", "sent");
  a.deliver("d4", "guest1", "sent");
  b.deliver("d3", "guest2", "sent");
  assert.equal(a.reach(), 1);
  assert.equal(b.reach(), 1);
  assert.equal(a.events().length, 4);
  assert.notEqual(a.events()[2].clubId, b.events()[0].clubId);
  assert.throws(() => a.deliver("d3", "guest2", "sent"), /conflict/);
});
