# MY CASE — Phase 5 QA & Production Readiness

## Scope and release safety

This phase validates the Phase 1–4 design/storefront work and records the remaining release gates. The work is performed on a preview branch only. Do not merge to `main`, run production migrations, change production Supabase settings, or promote a deployment without explicit release approval.

## Automated checks

The repository quality workflow runs on the Phase 4/5 branches and their pull requests:

1. `npm ci` — reproducible install from the committed lockfile.
2. `npm run typecheck` — TypeScript validation.
3. `npm run lint` — ESLint validation.
4. `npm run test:design` — MY CASE palette and contrast-token checks.
5. `npm run test:release` — storefront route, responsive CSS, reduced-motion and accessible control checks.
6. `npm run build` — Vite client, SSR and Nitro production build.
7. `npm audit --omit=dev --audit-level=high` — fail the release gate on high/critical production dependency advisories.

## Preview QA matrix

| Area | Validation | Status |
|---|---|---|
| Storefront route modules | Required shop route files exist | Automated |
| Responsive foundations | Mobile/tablet breakpoints and overflow safeguards | Automated source checks; visual device QA remains manual |
| Keyboard accessibility | Visible focus and named cart controls | Automated source checks |
| Reduced motion | Reduced-motion media query present | Automated source checks |
| Product unavailable state | Loading/error fallback and alert semantics | Automated source checks |
| TypeScript / ESLint | Full repository checks | CI |
| Production build | Client, SSR and Nitro build | CI + Vercel Preview |
| Production dependency audit | High/critical production advisories | CI |
| Product-populated cart/wishlist | Requires isolated preview catalog fixture | Pending fixture-based E2E |
| Checkout/payment and preorder | Requires isolated test credentials and test data | Pending controlled integration test |
| Mobile/tablet/desktop rendering | Real browser viewport and keyboard pass | Pending browser QA |

## Security and operations gates before production

- Keep the production Supabase project and data untouched during preview validation.
- Confirm frontend deployments use only publishable Supabase credentials; never expose service-role or secret keys to the browser.
- Review RLS policies, exposed views, Storage policies and privileged RPC permissions against the current production schema before release.
- Enable Supabase Auth leaked-password protection in the production project and verify the Security Advisor no longer reports the issue. This setting requires an authorized dashboard owner and is intentionally not changed by this preview-only phase.
- Verify a recent production backup/PITR recovery point and complete an isolated restore drill before any production migration or release. Do not treat the existence of backups as proof of recoverability.
- After an approved release, run production smoke tests for storefront, login, guest checkout, authenticated checkout, order tracking, admin dashboard, inventory and preorder fulfillment.
- Confirm payment providers and webhooks in a controlled test environment; do not send live payments during preview QA.

## Known inherited build observations

The Phase 4/5 Preview builds completed successfully but emitted non-blocking chunk-size and TanStack `inputValidator()` deprecation warnings. The CI audit is configured to fail on high/critical production advisories and currently reports one **moderate** production dependency advisory: `semver@6.3.1` (GHSA-rfgr-cjwv-66j6 / CVE-2026-137201), a ReDoS issue in crafted version-range parsing. The advisory identifies `semver@6.3.2` as the patched release for the 6.x line. This finding is not fixed by this phase; review the dependency tree, upgrade the compatible transitive dependency and regenerate the lockfile, then rerun the audit before production release. Do not hide the finding by raising the audit threshold. Bundle-size and deprecation warnings also remain tracked.

## Merge sequence and dependencies

The Phase 4 PR is based on `design/phase-3-storefront`; Phase 3 is based on Phase 2, and Phase 2/Phase 1 have their own PRs targeting `main`. Keep the dependency order intact and reconcile the current `main` branch drift before merging. Do not merge dependent PRs out of order or force-push over unrelated work.

## Release decision

Phase 5 implementation and automated release-gate setup are complete when the CI workflow is green. Production release remains **gated** until the pending data-seeded browser tests, Supabase Auth/backup checks, and ordered integration review are completed and approved.
