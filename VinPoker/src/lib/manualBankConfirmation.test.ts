import { describe, expect, it } from 'vitest';
import { manualBankConfirmation, type ManualBankIntent, type ManualBankOutcome } from './manualBankIntent';

const id = (n: number) => `37120000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const intent: ManualBankIntent = {
  version: 1, operation: 'record', actor_id: id(1), club_id: id(2), request_id: id(3),
  tournament_id: id(4), registration_id: id(5), bank_account_id: id(6),
  bank_reference: 'BANK-TEST', amount: 100000, note: null,
};
const outcome = (): ManualBankOutcome => ({ status: 'recorded', result: {
  ok: true, manual_receipt_id: id(7), movement_id: id(8), amount: 100000,
  received: 100000, remaining: 0, payment_state: 'paid', reconciliation_state: 'pending',
  seating: { ok: true, registration_id: id(5), entry_id: id(9), display_name: 'TEST PLAYER',
    receipt_code: 'T7-S3-TEST', table_number: 7, seat_number: 3 },
} });

describe('manual bank confirmation display', () => {
  it('keeps the exact receipt and placement after a verified record', () => {
    expect(manualBankConfirmation(id(1), id(2), intent, outcome())).toMatchObject({
      actorId: id(1), clubId: id(2), registrationId: id(5), manualReceiptId: id(7),
      amount: 100000, received: 100000, remaining: 0,
      placement: { entryId: id(9), playerName: 'TEST PLAYER', receiptCode: 'T7-S3-TEST', tableNumber: 7, seatNumber: 3 },
    });
  });
  it('does not publish a receipt for another actor or club, or an uncertain outcome', () => {
    expect(manualBankConfirmation(id(10), id(2), intent, outcome())).toBeNull();
    expect(manualBankConfirmation(id(1), id(10), intent, outcome())).toBeNull();
    expect(manualBankConfirmation(id(1), id(2), intent, { status: 'unknown' })).toBeNull();
  });
  it('retains payment proof without inventing placement for a different registration', () => {
    const value = outcome();
    if (value.status === 'recorded') value.result.seating = { ...value.result.seating as object, registration_id: id(10) };
    expect(manualBankConfirmation(id(1), id(2), intent, value)?.placement).toBeNull();
  });
  it('refuses malformed financial proof', () => {
    const value = outcome();
    if (value.status === 'recorded') value.result.amount = 1;
    expect(manualBankConfirmation(id(1), id(2), intent, value)).toBeNull();
  });
  it('keeps this transfer distinct from cumulative receipts and the outstanding balance', () => {
    const value = outcome();
    if (value.status === 'recorded') Object.assign(value.result, { received: 150000, remaining: 50000, payment_state: 'partial', seating: null });
    expect(manualBankConfirmation(id(1), id(2), intent, value)).toMatchObject({ amount: 100000, received: 150000, remaining: 50000, placement: null });
  });
});
