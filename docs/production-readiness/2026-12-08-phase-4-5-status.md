# MY CASE Production Readiness — 2026-12-08

## Scope
Phase 4 full-flow verification and Phase 5 production readiness. Production has not been promoted. This audit applied the two RPC permission hardening migrations plus the member-preorder checkout and per-quantity deposit fixes; no Production order or product records were changed.

## Verified

- Production RPC hardening migrations are present in the Production migration history:
  - `phase_2_production_rpc_permission_hardening`
  - `phase_2_revoke_trigger_only_execute`
- Production and TEST Supabase critical issue checks both return zero critical findings.
- Production direct API execution is denied for trigger-only functions reviewed in Phase 2; their owning triggers remain attached.
- Production `get_active_sale_for_item` is SECURITY INVOKER.
- Production guest checkout and guest payment capability RPCs retain their required anon access; member checkout remains authenticated-only.
- CI run `48116733178` passed: production dependency audit, TypeScript, ESLint, and production build. `npm audit --omit=dev` reported zero vulnerabilities.
- Vercel Preview deployment `dpl_8yjQTnBKoK8GHL2991n3xDSFBEFM` is READY on commit `bcf6f710f51eabcc10f60ae98887139f9971c166`. Production remains on `main`.
- TEST inventory receipt trigger flow passed a rollback-only SQL integration probe: receipt increased stock by the expected quantity inside the transaction and wrote one activity log; the deliberate rollback left zero QA rows, zero QA logs, and the product stock unchanged at 5.
- Production member and guest preorder checkout now have matching server-side checkout paths. Production member checkout RPC was aligned with the verified TEST implementation; the per-unit deposit aggregation now multiplies by line quantity.
- Production rollback-only SQL integration probes passed for member preorder checkout, guest preorder checkout, guest capability payment finalization, per-unit deposit totals, staff deposit ledger recording, guest preorder tracking, preorder-to-stock fulfillment, per-item shipment delivery updates, and supplier-shortage refund reconciliation. The probes deliberately rolled back; verification confirmed zero QA orders/items/payments/fulfillment/shortage rows remained and the test product was restored to its original IN_STOCK state.
- Storefront cart now skips stock availability checks for PREORDER lines, routes guests through `create_guest_order_with_items`, sends the returned guest capability to the explicit three-argument payment RPC, and waits for auth session initialization before enabling checkout.
- The admin backup page now labels its JSON output as a selected-table business export, pages through all rows in the included tables, includes preorder/payment/activity tables present in Production, and disables unsafe non-transactional browser-side restore. A separate backup/restore runbook documents the required Supabase Dashboard verification and isolated restore drill.

## Confirmed gaps / blockers

1. **Inventory accounting parity:** TEST has three additional tables (`inventory_costs`, `order_item_costs`, `purchase_order_payments`), `purchase_order_items.landed_unit_cost_mmk`, `private.stock_purchase_line_on_arrival()`, `private.apply_inventory_receipt_cost(...)`, and an inventory receipt activity trigger with staff read policy. Production still uses the older public stock receipt triggers and lacks this costing/history schema. This is a material inventory-accounting feature gap, not a simple trigger-only difference; the complete schema/function migration set and data reconciliation/backfill strategy must be captured and validated before applying to Production.
2. **Browser E2E:** GitHub CI currently runs dependency audit, typecheck, lint, and build; it does not run Playwright/Cypress browser tests. The preview URL could not be opened by the available browser/web access path, so no visual or authenticated browser flow is certified.
3. **Leaked password protection:** Supabase Security Advisor still reports `auth_leaked_password_protection` disabled on Production. This is an Auth Dashboard setting, not a database migration. The available Supabase project tools do not expose an Auth config update operation; do not claim it enabled.
4. **Backup / restore:** The app JSON export is now clearly marked as a selected-table export and its unsafe browser-side restore is disabled. It still is not a database backup and excludes Auth users, role assignments, Storage objects, schema, functions, and triggers. The Supabase project tools do not expose a read-only backup listing, and no backup timestamp/PITR window has been verified. Follow the new backup/restore runbook and confirm coverage in the Supabase Dashboard; do not perform a destructive restore as a test.
5. **Rollback readiness:** A runbook now documents deployment rollback versus database recovery, but no verified recent Production backup/restore point or tested restore drill is available in this audit. A Vercel rollback does not reverse database migrations or restore lost data.

## Release decision

**NO-GO — do not promote Preview to Production yet.**

Release gates:
- Reconcile TEST inventory-costing/activity-history migrations, including the three TEST-only tables and landed-cost calculations; add reviewed, version-controlled migration files and a data reconciliation/backfill plan before Production application.
- Enable leaked-password protection in Supabase Auth settings and verify the Advisor finding clears.
- Verify a current Supabase backup or PITR recovery point and document restore ownership/downtime; do not perform a destructive restore as a test.
- Run authenticated browser E2E for storefront catalog, guest/member checkout, stock reservation, guest tracking, preorder deposit/payment, fulfillment, and shortage resolution.
- Re-run CI, Supabase critical/security/performance checks, and Preview smoke tests; then prepare rollback steps for both deployment and database state.

## Production safety
No Production order/product data was changed by this audit. No Production deployment promotion, project restore, or broad RLS rewrite was performed.
