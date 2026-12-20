# MY CASE Delivery Management — Phase 5 Finance & COD Validation

Date: 20 Dec 2026

## Scope and safety
- Implemented in the existing MY CASE website; no new standalone website.
- Test Supabase project only: `jcmxnhhgjhirlqwujzvo`.
- Production project `gkqljdegkpnjvjiitgqd` was inspected read-only and not migrated or modified.
- COD cash is kept separate from `order_payment_transactions`; no customer payment, sales, inventory or preorder records are auto-created or changed.
- All functional test fixtures were wrapped in transactions and rolled back.

## Phase 5 implementation

### COD collection
- Collection uses a SECURITY INVOKER RPC.
- Requires the shipment to be delivered.
- Collected amount must equal the shipment's COD amount.
- Duplicate active COD settlement per shipment is prevented by a unique partial index.
- Collection updates shipment COD status and appends an immutable settlement event atomically.

### Courier remittance and reconciliation
- Collected → Remitted → Reconciled state machine, with reason-required Refund / Void exception actions.
- Captures net remitted amount, courier fee deducted, actual received amount, payment/bank reference and notes.
- Computes and stores reconciliation variance.
- A note is mandatory whenever variance is non-zero.
- Shipment COD status follows the settlement state.
- Invalid or repeated terminal transitions are rejected. The shipment COD status check also accepts the void state and mirrors it.
- COD event history is append-only.

### Courier payouts
- Separate payout ledger linked to courier.
- Supports amount, period start/end, note, payment reference and pending/paid/void state.
- Payout state transitions are controlled by SECURITY INVOKER RPC.
- Courier fee payouts are not conflated with COD collection or customer payments.

### Delivery Finance workspace
- Added a Delivery Finance navigation item and authenticated route.
- COD reconciliation ledger with collection, remittance, fee, actual receipt and variance.
- Courier payout ledger and mark-paid / void actions.
- Per-settlement immutable COD audit history is visible from the finance ledger.
- Search, status and date-range filters.
- Summary cards for collected COD, net remitted, outstanding/unmatched COD, variance and paid courier payouts.
- CSV exports for COD reconciliation and courier payouts.

## Validation results
- Staff transaction test: shipment progressed to delivered, COD collected, remitted and reconciled with zero variance — passed.
- Duplicate active COD collection was rejected — passed.
- Variance reconciliation without a note was rejected — passed.
- Variance of 2,000 was saved with required explanation — passed.
- Invalid COD terminal transition was rejected — passed.
- Void settlement state mirrored to shipment COD status — passed.\n- Refund settlement state mirrored to shipment COD status — passed.
- Courier payout creation and pending → paid transition — passed.
- Non-staff read/write denial and anonymous privilege denial for COD settlements, COD events and courier payouts — passed.
- All test data rolled back; current test DB counts for COD settlements, COD events, courier payouts and Phase 5 test fixtures are zero.
- Phase 5 migration is present in the test DB migration history.

## Release QA status
- Latest application preview build must be READY for the latest branch commit before marking deployment QA complete.
- Authenticated browser interaction, actual file upload/open for POD, and a populated test order dataset are still needed for full UI regression. These cannot be truthfully marked passed from database-only tests.
- No production migration or PR merge was performed.
