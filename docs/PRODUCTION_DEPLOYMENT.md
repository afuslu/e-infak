# Production deployment checklist

## Required environment

Set these values in the backend environment before enabling live payments:

- `ENVIRONMENT=production`, `DEBUG=false`, and a 32+ character `SECRET_KEY`
- `TENANT_PROXY_SECRET`: a 32+ character secret shared only by Next.js and the API
- `PAYMENT_CALLBACK_BASE_URL=https://api.e-infak.org` (or the public API gateway)
- `PAYMENTS_LIVE_ENABLED=true` only after each tenant has its Ziraat Pay credential map
- `CREDENTIALS_ENCRYPTION_KEY` is required. Preserve the existing Fernet key during deployment.
- `SENTRY_DSN` for production error alerts

Set `TENANT_PROXY_SECRET` and `INTERNAL_API_URL` in the Next.js environment. Browser requests are routed through `/api/backend/*`; do not expose the backend directly to browsers.

## Domains

- `https://hicretdernegi.org` → Next.js web app
- `https://kardeslikpayi.org` → Next.js web app
- `https://e-infak.org` → E-İnfak platform portal
- The payment callback domain must forward `/api/v1/payments/ziraatpay/return` to the backend without rewriting the POST body.

Run the deployment smoke test with `PUBLIC_DOMAINS=hicretdernegi.org,kardeslikpayi.org bash scripts/post_deploy_smoke.sh`. It verifies local health checks plus the public HTTPS entry points.

## Release gate

Run `make quality`, complete a Ziraat Pay sandbox payment and callback, then verify one card and one transfer donation per tenant. Confirm Sentry receives a test exception only in a non-production environment.


## Finance migration and operational checks

Back up PostgreSQL and restore the archive into an isolated database first. Schedule a maintenance window for table rewrites and index changes. Stop old writers and workers before applying **finance000001**. Rebuild all API and worker containers together. After migration run `python -m app.operations` in the backend container and save the counters. Run `python -m app.operations --differences` to group inconsistent ledger entries, refunds, donor and campaign summaries by organization and currency. It returns only mismatched records in aggregate, including absolute differences so that opposite errors cannot cancel each other out. Both commands exit with code 1 on actionable differences. Compare anomalies against receipts, imported opening balances and provider statements before adjusting any historical balance.

Use `/health` for liveness and `/ready` for the API schema and Redis checks. Inspect overdue outbox events and the existing daily backup summary separately. For a schema change the deployment script stops automatic image rollback. Prefer a compatible forward fix. A restore can discard later payments and needs a separate reconciliation plan.

For an uncertain refund inspect `GET /api/v1/admin/payments/{checkout_id}/refunds` and the acquiring bank statement. A successful sale query cannot confirm a refund. Do not resend a payment reversal while an earlier request remains pending or under review. Use the exact provider reference, amount, currency, payment order and receipt lines for reconciliation.

The abandoned checkout SMS task requires `organization.settings.abandoned_sms` to be true, the SMS feature, and a donor with current marketing consent. It defaults to off.

For tenant Android releases, provide `apps/mobile/google-services.<slug>.json` or configure the EAS file variable `TENANT_GOOGLE_SERVICES_FILE` with the matching Android package. Test delivery on the signed app. The development export only checks JavaScript packaging.
