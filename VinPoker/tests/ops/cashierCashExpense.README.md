# Cashier cash-expense handoff

CRITICAL, source and isolated TEST only. No production activation or database apply is authorized.

The Tour Cashier workbench can record an expense against its server-read open till. The operator reviews the club, category and amount, then explicitly confirms cash already paid. The existing `record_cashier_club_expense_v1` command owns authority, available cash, expense creation and the linked drawer debit. The browser does not calculate a till balance or write financial rows directly.

The new surface is dark unless all three build values equal `preview`:

- `VITE_OPS_CASHIER_CASH_EXPENSES_V1`
- `VITE_OPS_CASHIER_MUTATIONS`
- `VITE_FLOOR_UAT_ENV`

The server's existing `cashier_tour_settings.expense_cash_source_enabled` gate is independent and defaults OFF. Backend dependencies are the exact finance expense/source and authority migrations 418–420 (plus their guarded prerequisites). Owner cash-flow breakdown additionally requires pending423. Do not apply those sources or enable their production gates from this document.

The actor/club-scoped session journal freezes the request ID, original till and input before sending. Unknown outcomes remain recoverable after remount, session renewal and till closure. Explicit retry reuses the original command. Only a verified matching server receipt clears it; only a fresh definite SQL rollback permits correction. A changed actor/club/session invalidates an old callback. The receipt viewer reads the original month through the existing cashier-authorized `get_club_expenses` RPC and verifies club, period, expense ID, amount, date and paid-cash state. It does not send Cashier to the owner-only Club Admin route or grant any new permission.

For today's selected business date, freeze the actual review time in the intent. Other explicitly selected dates retain the existing local-noon date convention. Retry never advances that timestamp, even after midnight. Receipt day/month are interpreted in Asia/Ho_Chi_Minh, including a UTC timestamp on the previous calendar day at a month boundary. Historical committed expenses are never rewritten.

Component tests cover confirmation, duplicate clicks, lost ACK/remount, original-till retry, conflicting/unverified responses, storage failure/corruption, session changes, bounded waits, rollback handling and integer inputs. Workbench regressions and rollout-gate tests cover the surrounding surface. Mock tests do not certify genuine Auth, native commit/rollback, source lineage or the hosted UI. Retain separate real operator → committed expense/receipt/debit → owner read evidence before acceptance.

This does not resolve the open same-club V04 funding + canonical PT composition or qualify full canonical64 lineage.
