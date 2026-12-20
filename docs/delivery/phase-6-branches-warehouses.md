# MY CASE Delivery Management — Phase 6: Branch & Warehouse

## Scope
Phase 6 adds branch and warehouse operations inside the existing authenticated MY CASE website. It is additive and does not replace the existing Inventory, Products, Orders, Purchase Orders, or Preorder modules.

## Delivered
- Branch directory with unique branch code, name, address, city, phone, active state and notes.
- Warehouse directory linked to a branch, with warehouse code, manager and phone.
- Warehouse-local stock records and opening balances.
- Stock inbound, outbound and adjustment movements with quantity validation.
- Immutable movement audit history; direct update/delete/truncate is denied.
- Warehouse-to-warehouse transfer workflow. Completing a transfer atomically deducts source quantity, credits destination quantity, writes paired transfer-out/transfer-in ledger events, and marks the transfer completed.
- Delivery shipments can optionally record an origin warehouse and destination branch/warehouse.
- Staff/admin RLS access only; anonymous table access and RPC execution are denied.

## Inventory safety boundary
The new delivery_warehouse_stock ledger is intentionally separate from legacy products.stock_in, products.sold_qty, product_variants.stock_in, and other existing inventory calculations. No existing inventory rows are backfilled, mutated, or reconciled automatically. Existing MY CASE stock remains untouched. A future controlled reconciliation/sync phase must be designed and tested before any cross-module stock deduction is enabled.

## Test database validation
Applied to the dedicated MY CASE test Supabase project only. Verified:
- All six new tables have RLS enabled.
- No anonymous table grants on warehouse tables.
- Both guarded RPCs are executable by authenticated and not anon.
- Transactional QA created a branch and two warehouses, posted an opening quantity of 25, completed a transfer of 10, verified source 15/destination 10 and two ledger events, and confirmed an outbound movement exceeding available stock is rejected.
- All QA fixtures were rolled back.
- Production Supabase project was not modified.

## Remaining release gates
- Authenticated browser QA for branch/warehouse CRUD, stock movements, transfers, and shipment warehouse selection.
- Validate behavior with representative product/order data and admin/staff accounts.
- Full regression test of existing Inventory, Orders and Preorder pages.
- No production migration or PR merge without explicit approval.