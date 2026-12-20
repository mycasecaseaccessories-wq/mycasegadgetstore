# MY CASE Production Backup & Recovery Runbook

## Current state

- A browser-side JSON export is available for selected application tables only. It is not a database backup.
- The app's Restore from File action has been disabled because sequential browser upserts are not a complete or atomic database restore.
- No Production backup timestamp, PITR recovery window, or restore drill has been verified by this audit.
- Do not infer that automatic backups exist until the Production project plan and Dashboard backup list are checked.

## Verify backup coverage before release

1. Open the Production Supabase project.
2. Go to **Database → Backups**.
3. Record the latest successful backup timestamp and the available retention window.
4. Confirm the project plan. Supabase documents daily automatic database backups for Pro, Team, and Enterprise; the documented retention windows are 7, 14, and up to 30 days respectively. Free projects do not receive automatic daily backups.
5. If the required recovery point objective is shorter than the daily backup interval, review the PITR add-on and confirm the actual earliest/latest recovery points shown in the Dashboard.
6. Confirm Storage object protection separately. Database backups contain Storage metadata, not the underlying Storage objects.

## Restore drill (must be isolated)

1. Choose **Restore to a New Project** where available, or use a separate recovery project. Do not restore over Production as a test.
2. Restore from the selected backup/PITR timestamp.
3. Verify database tables, constraints, indexes, RLS policies, functions, triggers, sequences, and representative business records.
4. Verify Auth configuration/users and Storage objects separately; do not assume they are fully restored by the database backup.
5. Re-run application smoke tests against the isolated recovery project.
6. Record restore start/end time, recovery point, missing items, and measured recovery time.

## Application release rollback

1. Keep the last known-good Production Vercel deployment available.
2. If a new deployment fails without a database incompatibility, roll the Vercel Production alias back to the previous known-good deployment.
3. If a database migration is involved, do not assume a Vercel rollback reverses database state. Prefer a forward-fix migration unless the tested recovery procedure requires a database restore.
4. Before any Production migration, record the current migration history and verify a recoverable database backup/PITR point.
5. After recovery, validate storefront catalog, guest/member checkout, stock reservation, guest tracking, preorder payments, fulfillment, shortage refunds, and admin access.

## Recovery targets

RPO and RTO are **not yet approved or measured**. Set them only after confirming the project plan, actual backup/PITR retention, and a successful isolated restore drill.

## Official references

- Supabase Database Backups: https://supabase.com/docs/guides/platform/backups
- Supabase Password Security: https://supabase.com/docs/guides/auth/password-security
- Supabase restore to a new project: https://supabase.com/docs/guides/platform/clone-project
