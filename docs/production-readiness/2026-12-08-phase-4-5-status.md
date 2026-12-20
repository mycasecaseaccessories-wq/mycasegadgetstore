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
- Latest CI run `48121315841` passed: production dependency audit, TypeScript, ESLint, and production build. `npm audit --omit=dev` reported zero vulnerabilities.
- Vercel Preview deployment `dpl_HGMuBweFacZbph1GD2JYr7XrsLzF` is READY on commit `290b5288366162a7230a4f68a756efce94568ca4`. Production remains on `main`.
- TEST inventory receipt trigger flow passed a rollback-only SQL integration probe: receipt increased stock by the expected quantity inside the transaction and wrote one activity log; the deliberate rollback left zero QA rows, zero QA logs, and the product stock unchanged at 5.
- Production now has the Phase B inventory receipt activity trigger and the narrowly scoped staff-read-inventory activity policy. A rollback-only Production probe confirmed stock-in and one accurate inventory activity record; after rollback, no QA receipt/log rows remained and product stock was unchanged.
- Latest Preview deployment `dpl_HGMuBweFacZbph1GD2JYr7XrsLzF` reached READY on commit `290b5288366162a7230a4f68a756efce94568ca4`. Browser QA returned HTTP 200 for storefront, product detail, cart, and tracking routes; no React hydration errors or HTTP errors remained on Preview.
- Preview browser E2E passed for published zero-stock visibility (4 TEST products), parent-product preorder detail, variant-level preorder detail, guest preorder checkout with the correct deposit, guest in-stock checkout with stock reservation, and guest order tracking. Test orders were deleted after verification and stock reservations returned to zero.
- Production read-only storefront smoke test returned HTTP 200 and displayed all 5 published products. Production still shows the old hydration warning because the hydration fix is in Preview only and has not been promoted.
- Production member and guest preorder checkout now have matching server-side checkout paths. Production member checkout RPC was aligned with the verified TEST implementation; the per-unit deposit aggregation now multiplies by line quantity.
- Production rollback-only SQL integration probes passed for member preorder checkout, guest preorder checkout, guest capability payment finalization, per-unit deposit totals, staff deposit ledger recording, guest preorder tracking, preorder-to-stock fulfillment, per-item shipment delivery updates, and supplier-shortage refund reconciliation. The probes deliberately rolled back; verification confirmed zero QA orders/items/payments/fulfillment/shortage rows remained and the test product was restored to its original IN_STOCK state.
- Storefront cart now skips stock availability checks for PREORDER lines, routes guests through `create_guest_order_with_items`, sends the returned guest capability to the explicit three-argument payment RPC, and waits for auth session initialization before enabling checkout.
- The admin backup page now labels its JSON output as a selected-table business export, pages through all rows in the included tables, includes preorder/payment/activity tables present in Production, and disables unsafe non-transactional browser-side restore. A separate backup/restore runbook documents the required Supabase Dashboard verification and isolated restore drill.

## Confirmed gaps / blockers

1. **Phase C accounting scope (deferred):** TEST has three additional tables (`inventory_costs`, `order_item_costs`, `purchase_order_payments`), `purchase_order_items.landed_unit_cost_mmk`, and landed-cost accounting routines that Production does not have. The current Phase 1.1 storefront/checkout code does not reference these Phase C tables. They are deliberately not copied into Production without the full source migrations, accounting reconciliation, and backfill plan; treat them as a separate Phase C release.
2. **Production browser verification after release:** Preview browser E2E is complete, but Production still runs the old `main` deployment and shows React hydration error #418. The hydration fix is in the READY Preview and must be included in the eventual release; run a Production smoke test after promotion.
3. **Leaked password protection:** Supabase Security Advisor still reports `auth_leaked_password_protection` disabled on Production. This is an Auth Dashboard setting, not a database migration. The available Supabase project tools do not expose an Auth config update operation; do not claim it enabled.
4. **Backup / restore:** The app JSON export is now clearly marked as a selected-table export and its unsafe browser-side restore is disabled. It still is not a database backup and excludes Auth users, role assignments, Storage objects, schema, functions, and triggers. The Supabase project tools do not expose a read-only backup listing, and no backup timestamp/PITR window has been verified. Follow the new backup/restore runbook and confirm coverage in the Supabase Dashboard; do not perform a destructive restore as a test.
5. **Rollback readiness:** A runbook now documents deployment rollback versus database recovery, but no verified recent Production backup/restore point or tested restore drill is available in this audit. A Vercel rollback does not reverse database migrations or restore lost data.

## Release decision

**NO-GO — Preview E2E is green, but do not promote to Production until leaked-password protection and a recoverable Production backup/PITR point are verified.**

Release gates:
- Enable leaked-password protection in Supabase Auth settings and verify the Advisor finding clears.
- Verify a current Supabase backup or PITR recovery point and complete an isolated restore drill; do not perform a destructive restore as a test.
- Merge the reviewed feature PR only after the Auth and backup gates are verified, then promote the READY Preview through the normal release process.
- Run a post-promotion Production smoke test for catalog, guest/member checkout, stock reservation, guest tracking, preorder deposit/payment, fulfillment, and shortage resolution.
- Keep Phase C accounting as a separate release with its own reviewed migration and backfill plan.

## Production safety
No Production order/product data was changed by this audit. No Production deployment promotion, project restore, or broad RLS rewrite was performed.
