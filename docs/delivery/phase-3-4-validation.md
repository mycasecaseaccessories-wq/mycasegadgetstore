# MY CASE Delivery Management — Phase 3 & Phase 4 Validation

Date: 20 Dec 2026

## Scope and safety
- Changes are confined to the existing MY CASE website and the dedicated test Supabase project `jcmxnhhgjhirlqwujzvo`.
- Production Supabase project `gkqljdegkpnjvjiitgqd` was not migrated or modified.
- Existing Orders, Preorder Management, Inventory, Customer and Payment modules were not replaced.
- All SQL test fixtures below were created inside transactions and rolled back; no test customer, order, courier, shipment, return or POD rows were retained.

## Phase 3 — Admin delivery workspace

Implemented in the existing authenticated app:
- Shipment list, search, status filter and delivery summary.
- Shipment creation from an existing order with customer address/phone prefill.
- Courier directory and courier assignment.
- Tracking number, shipping fee and COD amount.
- Status timeline and COD collection ledger.
- Admin/staff-only navigation and route guard.
- Valid status transitions are enforced by a SECURITY INVOKER RPC; shipment update and timeline append are atomic.

### Phase 3 test results
1. **Admin permission:** authenticated admin was able to insert, read and delete a temporary courier record inside a rolled-back transaction.
2. **Staff permission:** staff role was simulated transactionally on the existing test identity; temporary customer, order, courier and shipment were created, status/timeline updated, COD collected and read back. All assertions passed.
3. **Non-staff and anonymous denial:** a JWT subject with no admin/staff role could not read or insert delivery records; anonymous SELECT was denied.
4. **Orders / Preorder regression smoke:** authenticated staff could query the existing Orders and Preorder Fulfilments tables; no existing rows were present in the dedicated test DB. No Orders/Preorder records were modified.

Additional checks:
- Delivery status timeline UPDATE/DELETE attempts were rejected.
- Valid state transitions passed; an invalid direct jump (pending to delivered) was rejected.
- All fixtures were rolled back.

**Scope note:** These are database/RLS integration tests using transaction-scoped role/JWT simulation, not separate interactive logins in a browser. The test database contains no representative live order/customer data, so full production-like Orders/Preorder regression against a populated dataset remains a pre-production task.

## Phase 4 — Returns, Exchanges & Proof of Delivery

Implemented:
- New authenticated **Returns & POD** workspace in the existing sidebar.
- Return/exchange request creation linked to an existing order and optional shipment.
- Request review and lifecycle statuses: requested, approved/rejected, pickup scheduled, picked up, received, inspecting, exchange processing, exchanged, refund pending/refunded, completed or cancelled.
- Resolution notes and status timestamps.
- POD capture: receiver name, relationship, delivery note, optional GPS coordinates, photo/file upload or external photo URL, and optional signature URL.
- POD evidence is stored in a private `delivery-proofs` bucket (JPEG/PNG/WEBP/PDF, max 10 MB). Admin/staff can read/upload; anonymous access is denied. Unlinked failed uploads may be cleaned up; saved POD evidence cannot be overwritten/deleted through the app.
- POD capture runs through a SECURITY INVOKER RPC that only accepts out-for-delivery / failed-attempt shipments, inserts the immutable proof record, marks the shipment delivered and appends the delivery timeline event in one transaction.\n- Return/exchange transitions are also enforced by a SECURITY INVOKER RPC; invalid jumps and terminal-state rewrites are rejected.

### Phase 4 test results
- Staff role successfully advanced a temporary exchange request through approval, pickup, receipt, inspection, exchange and completion. Invalid terminal-state rewrite was rejected.
- POD RPC created a proof record from an out-for-delivery shipment, marked it delivered and appended the delivered timeline event. Direct POD capture from an ineligible status is rejected.
- POD UPDATE was rejected (append-only).\n- Phase 5 COD collection, remittance and reconciliation are described separately in `docs/delivery/phase-5-finance-validation.md`.
- Non-staff and anonymous read/write checks were denied.
- Invalid coordinates and duplicate POD are constrained by database checks/unique shipment reference.
- All test fixtures were rolled back.

## Remaining release gates
- Confirm the newest Vercel preview build is READY and test both pages interactively with a signed-in MY CASE test account.
- Upload and open an actual photo in the private bucket through the browser UI.
- Validate return/exchange handling against real business rules and a populated test order dataset.
- Production migration remains separate and requires explicit approval after preview QA. No production changes have been made.
