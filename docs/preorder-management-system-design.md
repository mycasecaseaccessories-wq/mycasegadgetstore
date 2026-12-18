# My Case Preorder Management — System Design

## Confirmed business rules
- Payment: accept either a deposit followed by a balance payment, or full payment.
- Shipping: fulfill and ship each order item independently; one order can have multiple shipments and delivery states.
- Supplier shortage: record the affected quantity and let the customer choose a refund or an alternative product.

## Phase 1.1 data model
- `order_payment_transactions`: append-oriented record of deposit, balance, full-payment, and refund events. Supports payment references and idempotency keys.
- `preorder_fulfillments`: one fulfillment/shipment record per order item, with independent recipient, address, carrier, tracking, fee, and status.
- `preorder_shortage_resolutions`: shortage case per order item, recording affected quantity and refund/alternative resolution.

All tables are RLS-enabled. Customers can read records belonging to their own order. Staff/admin can operate fulfillment and shortage cases; payment records can be inserted by staff/admin and updated/deleted only by admins. Anonymous access is revoked.

## Phase 1.2 Admin UI
Add a Preorders workspace with filters for payment, supplier status, shipment status, and shortage cases. Add per-line actions for recording deposit/balance/refund, creating an individual shipment, and resolving shortages.

## Phase 1.3 Storefront
Show preorder availability and estimated waiting time, allow deposit or full payment, and disclose deposit/balance amounts before order submission.

## Phase 1.4 Customer tracking
Expose order-item-level payment, shortage decision, and shipment tracking to the authenticated order owner.

## Phase 1.5 release gates
Run migration against a staging database, validate RLS using customer/staff/admin roles, run TypeScript/build/tests, verify mobile UI, and deploy only after checks pass. No production migration is applied by this change.
