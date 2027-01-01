import assert from "node:assert/strict";
import { createNativeReceiptHandler } from "../cashier/buyinReceiptHandler.local.mjs";

export function webReceipt(sql) {
  sql("ALTER TABLE public.clubs ADD COLUMN IF NOT EXISTS address text, ADD COLUMN IF NOT EXISTS tv_logo_url text;");
  let actor;
  const handler = createNativeReceiptHandler(sql, () => actor);
  return async (code, payment, received, remaining, review = false) => {
    assert.match(code, /^VINREG[A-Z0-9]{8}$/);
    const [id, player] = sql(`SELECT id,player_id FROM public.tournament_registrations
      WHERE upper(reference_code)='${code}'`).trim().split("|");
    actor = player;
    const response = await handler(new Request("http://local.invalid/receipt", {
      method: "POST", headers: { Authorization: "Bearer LOCAL_TEST" },
      body: JSON.stringify({ registration_id: id }),
    }));
    assert.equal(response.status, 200);
    const { receipt } = await response.json();
    assert.equal(receipt.registration_id, id);
    assert.equal(receipt.payment_state, payment);
    assert.equal(receipt.payment_review, review);
    assert.equal(receipt.received_amount, received);
    assert.equal(receipt.remaining_amount, remaining);
    if (payment === "refunded") {
      assert.equal(receipt.status, "refunded");
      assert.ok(Date.parse(receipt.refunded_at));
    }
    console.log("PASS web receipt", payment, review ? "review" : "");
  };
}
