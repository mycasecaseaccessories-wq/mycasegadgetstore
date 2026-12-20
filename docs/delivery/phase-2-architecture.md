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

## Phase 3 integration work

1. Add Delivery Management navigation and route in the existing authenticated layout.
2. Build courier directory and shipment create/edit screens.
3. Link normal Orders to one or multiple shipments.
4. Add timeline events on each status transition.
5. Add COD settlement entry and reconciliation reports.
6. Add customer-safe tracking endpoint after security review.
7. Add rider workflows after role and access design.
8. Add compatibility mapping between legacy order delivery fields and shipment status.

## Validation checklist before any production rollout

- Apply migration to an active test database only.
- Confirm four tables, indexes, constraints, and RLS policies exist.
- Verify anonymous SELECT/INSERT is denied.
- Verify authenticated non-staff cannot read or mutate delivery tables.
- Verify admin/staff CRUD succeeds.
- Verify tracking number uniqueness and invalid status/negative amount checks.
- Verify deleting an order cascades its shipments/events only as specified; COD rows restrict shipment deletion.
- Run Supabase security/performance/health issues after migration.
- Run frontend build and end-to-end order/preorder regression tests before production.
