# MY CASE Delivery Management — Phase 2 Architecture

## Scope and guardrails

This phase defines the database foundation for Delivery Management inside the existing MY CASE website. It is additive and must not replace the existing Orders, Preorder Management, Inventory, Customers, or Payment modules.

Production project reference verified: `gkqljdegkpnjvjiitgqd`. Production was inspected read-only. No production schema or data was changed in Phase 2.

## Existing schema reused

- `orders`: current order lifecycle, `delivery_status`, `tracking_number`, customer snapshot and totals.
- `order_items`: supports item-level shipment association.
- `customers`: existing address, city, region and phone information.
- `preorder_fulfillments`: remains the dedicated per-item preorder fulfilment/shipping workflow.
- `user_roles` and `private.has_role`: existing admin/staff authorization.

Do not duplicate or replace preorder fulfilments. The new shipment tables are intended for regular order parcel operations and split shipments.

## New tables

| Table | Purpose |
|---|---|
| `delivery_couriers` | Courier/provider directory, active state and service area |
| `delivery_shipments` | One physical parcel per row; order and optional order-item linkage |
| `delivery_status_events` | Status timeline, operator, note and location |
| `delivery_cod_settlements` | COD collection, remittance and reconciliation ledger |

## Shipment lifecycle

`pending → preparing → ready_for_pickup → picked_up → in_transit → out_for_delivery → delivered`

Exception states: `delivery_failed`, `returned`, `cancelled`.

A shipment can be linked to an order and optionally an order item. Multiple shipment rows can reference one order to support split delivery. Tracking numbers are unique when provided.

## COD lifecycle

`pending → collected → remitted → reconciled`

Refund/void states are retained for exception handling. COD settlement is intentionally separate from `order_payment_transactions` so delivery cash collection cannot be mistaken for a customer deposit or online payment.

## Security

- RLS enabled on every new public table.
- Only authenticated admin/staff roles can read or mutate operational delivery tables in this foundation.
- No anonymous access is granted.
- Customer-facing tracking must be implemented later through a narrowly scoped read-only RPC/token; do not expose recipient address, phone, or COD fields through a broad public SELECT.
- Rider-specific permissions should be introduced with a dedicated verified rider identity and limited RPC operations, not by granting the staff role.

## Compatibility and migration safety

- Existing `orders.delivery_status` and `orders.tracking_number` remain unchanged.
- Existing `preorder_fulfillments` remains unchanged.
- No automatic backfill from legacy order fields is included; a later compatibility/backfill step must be tested against real order data and must be idempotent.
- No stock reservation, sales, payment, or preorder state is modified by this migration.
- The migration is additive and intended for the test database first.

## Phase 3 integration work — implemented

- Added an authenticated Delivery Management route and sidebar navigation.
- Added shipment list, search and status filtering, summary cards, and shipment creation from an existing order.
- Loads recipient address from the linked customer record; COD defaults to the unpaid balance when available.
- Added courier directory creation and courier assignment.
- Added status updates with a delivery event timeline.
- Added COD collection entry and a COD ledger view.
- Existing Orders and Preorder Management pages were not rewritten.

## Test database validation — 20 Dec 2026

- Applied the additive delivery schema to the dedicated test project only.
- Confirmed the four delivery tables exist with RLS enabled.
- Confirmed one admin/staff policy per table.
- Confirmed anon has no SELECT privilege on the four tables.
- Removed authenticated TRUNCATE, REFERENCES, and TRIGGER privileges from all four tables.
- Made status events append-only: staff/admin can SELECT and INSERT, but cannot UPDATE or DELETE timeline entries.
- Production project remains untouched.
- The test database currently has no representative order/customer data, so full UI CRUD, role-based user testing, and Orders/Preorder regression tests still need a seeded test account/data set.

## Remaining before production rollout

1. Verify authenticated admin/staff CRUD and non-staff denial using dedicated test accounts.
2. Seed non-production order/customer fixtures and test shipment creation, timeline, COD, and error paths.
3. Run full Orders and Preorder regression checks.
4. Review Supabase security/performance/health findings.
5. Only then prepare a separate, explicitly approved production migration.
