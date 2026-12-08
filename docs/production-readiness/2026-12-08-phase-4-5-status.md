# MY CASE Production Readiness — 2026-12-08

## Scope
Phase 4 full-flow verification and Phase 5 production readiness. Production has not been promoted or modified by this audit except for the two already-applied RPC permission hardening migrations recorded below.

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

## Confirmed gaps / blockers

1. **Inventory accounting parity:** TEST has `private.stock_purchase_line_on_arrival()` and `private.apply_inventory_receipt_cost(...)`, plus `purchase_order_items.landed_unit_cost_mmk` and an inventory receipt activity trigger. Production still uses the older public `auto_stock_in_on_arrival()` / `auto_stock_in_on_insert()` trigger functions and lacks the TEST receipt-history trigger. Do not copy this blindly: the TEST function allocates cargo cost and calls a private costing routine; the complete schema/function migration set and backfill strategy must be captured and validated before applying to Production.
2. **Pre-order checkout path:** `src/routes/shop/cart.tsx` rejects any cart containing a PREORDER item before the subsequent deposit-payment handling. That makes the displayed preorder/deposit path unreachable from this checkout handler. Confirm intended storefront behavior and fix/test the path before declaring public preorder checkout complete.
3. **Browser E2E:** GitHub CI currently runs dependency audit, typecheck, lint, and build; it does not run Playwright/Cypress browser tests. The preview URL could not be opened by the available browser/web access path, so no visual or authenticated browser flow is certified.
4. **Leaked password protection:** Supabase Security Advisor still reports `auth_leaked_password_protection` disabled on Production. This is an Auth Dashboard setting, not a database migration. The available Supabase project tools do not expose an Auth config update operation; do not claim it enabled.
5. **Backup / restore:** Supabase's project toolset exposes a project restore action but no read-only scheduled-backup listing or restore-point verification. The restore action is destructive and was not called. The in-app JSON backup page is not a database backup: it omits Auth/roles and several operational tables (including preorder fulfillment, shortage resolution, payment transaction, and inventory activity data), and its import is not transactional. It must not be treated as a complete disaster-recovery plan.
6. **Rollback readiness:** No verified recent Production backup/restore point or tested restore drill is available in this audit. A rollback plan can preserve the prior Vercel deployment, but that does not reverse database migrations or restore lost data.

## Release decision

**NO-GO — do not promote Preview to Production yet.**

Release gates:
- Implement and validate the intended preorder checkout flow.
- Reconcile TEST inventory-costing/activity-history migrations and add reviewed, version-controlled migration files before Production application.
- Enable leaked-password protection in Supabase Auth settings and verify the Advisor finding clears.
- Verify a current Supabase backup or PITR recovery point and document restore ownership/downtime; do not perform a destructive restore as a test.
- Run authenticated browser E2E for storefront catalog, guest/member checkout, stock reservation, guest tracking, preorder deposit/payment, fulfillment, and shortage resolution.
- Re-run CI, Supabase critical/security/performance checks, and Preview smoke tests; then prepare rollback steps for both deployment and database state.

## Production safety
No Production order/product data was changed by this audit. No Production deployment promotion, project restore, or broad RLS rewrite was performed.
