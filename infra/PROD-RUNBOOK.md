# Production deployment runbook (Bicep)

Bicep is the canonical production provisioning route: `infra/main.bicep` +
`infra/main.prod.bicepparam` (decided 2026-12-02; see [docs/specs.md](../docs/specs.md) §20
"Production environment" and [docs/prod-todo.md](../docs/prod-todo.md) row 2.1). The manual `az`
route in `docs/prod-runbook.md` is **superseded**; do not mix the two (names and plan collide).

> **Every Azure command below is documentation only. Do not run any of them (not even
> `what-if`) until Manish approves it in kanban task t_b5358fd5's comments.**

## 1. Parameters to confirm (`infra/main.prod.bicepparam`)

| Parameter | Current value | Owner must do / confirm before deploying |
|---|---|---|
| `env` | `prod` | Nothing. Also switches on the Cosmos delete lock (`cosmos-delete-lock`). |
| `location` | `germanywestcentral` | Confirm (German processor, specs §20). |
| `staticWebAppLocation` | `westeurope` | Nothing: Static Web Apps are not offered in Germany West Central. |
| `staticWebAppSku` | `Free` (default; production line commented out) | **Set to `Standard` and redeploy BEFORE real restaurants rely on production.** Free has no service level agreement, a 100 GB/month traffic limit, and a cap of 10 Free sites per region per subscription (the first production deploy hit it, section 14). Changing the plan on an existing site is done in place by the redeploy (or `az staticwebapp update --sku Standard`). About US$9 per site per month (price not re-checked). |
| `functionAppName` | `restaurant-ordering-system` | Globally unique (becomes `<name>.azurewebsites.net`); check availability (step 3). `promote.yml` deploys to this exact name. |
| `storageAccountName` | `restaurantordsysprod` | Globally unique, 3–24 lowercase alphanumerics; check availability (step 3). |
| `cosmosAccountName` | `restaurant-ordering-system-db-prod` | Globally unique; check availability (step 3). |
| `databaseName` | `restaurant-ordering-system-db` | Nothing. |
| `cosmosBackupTier` | `Continuous30Days` | Confirm. Auto-failover behaviour is untested (section 9). |
| `createLogAnalytics` | `true` | Nothing. |
| `blobSoftDeleteDays` | `30` | Nothing. |
| `githubFederatedSubject` | `repo:Fair-Technology/restaurant-ordering-system-backend:environment:production` | Re-verify the subject format: `gh api repos/Fair-Technology/restaurant-ordering-system-backend/actions/oidc/customization/sub`. |
| `githubFederatedSubjectImmutable` | `repo:Fair-Technology@175465322/restaurant-ordering-system-backend@1050545921:environment:production` | Same check; the immutable form is what the token actually carries. |
| `prodEmailDomainName` | *(commented out)* | Name the sending domain, but do **not** enable email yet (section 7). |
| `enableAcsEmail` | *(commented out; defaults to `false`)* | Leave `false` until t_4b8ab81d is complete (section 7). |

The 17 Cosmos containers in `main.bicep`'s `containers` array (including `option_groups`) match
`infra/live-containers.json` exactly.

## 1a. Deploy order — hard rule

Always deploy in this order:

1. **Infrastructure (Bicep)** first (section 5).
2. **Secret app settings** second (section 6; the exact command is in `infra/README.md`,
   "Creating a new environment", point 1, so it is not repeated here).
3. **App package** (the function code zip) last.

Why: the Function App's worker loads the code (`dist/index.js`) regardless of order, but it
**refuses to index or start the functions until the required secrets exist**. Observed failure,
2026-12-03 rehearsal: `Worker was unable to load entry point dist/index.js: STORAGE_ACCOUNT_NAME and
STORAGE_ACCOUNT_KEY environment variables are required`. The app loads its code but fails to index
functions until the secrets exist. Deploying the package before the secrets exist does not fail
loudly at deploy time; it fails at runtime/startup.

## 2. Local compile checks (no Azure calls)

```bash
az bicep build --file infra/main.bicep
az bicep build-params --file infra/main.prod.bicepparam
az bicep lint --file infra/main.bicep
```

These prove the template compiles and lints. They do **not** prove Azure will accept every
property, name or quota at deploy time.

## 3. Name availability (do not run until approved)

```bash
az cosmosdb check-name-exists -n restaurant-ordering-system-db-prod   # prints true if TAKEN
az storage account check-name -n restaurantordsysprod                  # nameAvailable: true/false
# Function App: no dedicated az subcommand. Either the REST call:
az rest --method post \
  --url "https://management.azure.com/subscriptions/<subscriptionId>/providers/Microsoft.Web/checkNameAvailability?api-version=2023-12-01" \
  --body '{"name":"restaurant-ordering-system","type":"Microsoft.Web/sites"}'
# or a cheap, weaker hint: does the hostname already resolve?
nslookup restaurant-ordering-system.azurewebsites.net
```

`check-name-exists` and `check-name` only say the name is free *now*; they do not reserve it.
The DNS lookup is only a hint (an existing app resolves, but a recently deleted one may still hold
the name); the REST call is the authoritative check for the Function App.

## 4. Dry run against a throwaway group (do not run until approved)

Never against `rg-restaurant-ordering-system-prod` or dev.

```bash
az group create -n rg-speiseland-prod-dryrun -l germanywestcentral
az deployment group what-if -g rg-speiseland-prod-dryrun \
  -f infra/main.bicep -p infra/main.prod.bicepparam
# only if a real (non-what-if) rehearsal is also approved:
#   az deployment group create -g rg-speiseland-prod-dryrun -f infra/main.bicep -p infra/main.prod.bicepparam
az group delete -n rg-speiseland-prod-dryrun --yes
```

`what-if` previews changes and catches many template errors, but it does not prove every
property will be accepted at deploy time, and it never exercises runtime behaviour. Note the
Cosmos delete lock would block deleting the dry-run group's Cosmos account (and so the group) if a
real rehearsal is run with `env=prod`: remove the lock first (see `infra/README.md`) or override
`env` for the rehearsal. Global names used in a rehearsal are also globally occupied until deleted.

## 4a. Rehearsal recipe (repeat for the next rehearsal)

Distinct from section 4 (what-if only): a real deploy into a disposable group, from the
2026-12-03 rehearsal (§12). Any command shown is an example: documentation only, do not run
without approval.

1. **Temporary parameter file with overridden names.** Copy `infra/main.prod.bicepparam` to a
   temporary file and override `functionAppName`, `storageAccountName` and `cosmosAccountName` so
   they do not collide with the real prod globally-unique names. Keep this file **outside the
   repo** (not committed, not tracked); it exists only on the operator's machine for the
   rehearsal.
2. **Deploy with `env=prod`**, not another throwaway value, so the Cosmos delete lock is created
   and exercised exactly as a real prod deploy would.
3. **Remove the Cosmos delete lock before deleting the group** (§12 point 3; `infra/README.md`,
   "Cosmos delete lock"). Otherwise deleting anything under the Cosmos account (account,
   database, containers) is blocked.
4. **Force-delete the Log Analytics workspace** as part of teardown. Azure soft-deletes these by
   default, so a normal group delete can leave a soft-deleted workspace that still occupies the
   name.
5. **Verify the global names are free again** after teardown (Function App, storage account,
   Cosmos account) with the name-availability checks in section 3.
6. **Operator note:** Manish deleted nothing in dev or production during the 2026-12-03
   rehearsal; only resources inside the disposable throwaway group were touched and removed.

```bash
# Example only (documentation only, do not run without approval); <tmp-params> lives outside the repo
az deployment group create -g rg-speiseland-rehearsal -f infra/main.bicep -p <tmp-params>
```

## 5. Real deploy (do not run until approved)

```bash
az group create -n rg-restaurant-ordering-system-prod -l germanywestcentral
az deployment group create -g rg-restaurant-ordering-system-prod \
  -f infra/main.bicep -p infra/main.prod.bicepparam
```

The template replaces the Function App's **whole app-settings list** on every deploy, so never
re-run it over a configured environment without re-applying the secrets (step 6).

## 6. Secret app settings

Run the exact `az functionapp config appsettings set` command in `infra/README.md` ("Creating a
new environment", point 1), targeting `-g rg-restaurant-ordering-system-prod -n
restaurant-ordering-system`. It sets, by name: `COSMOS_DB_KEY`, `STORAGE_ACCOUNT_KEY`,
`ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_TENANT_NAME`, `WORKFORCE_TENANT_ID`,
`WORKFORCE_API_CLIENT_ID` (without these two superadmin tokens are refused), `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `STAFF_JWT_SECRET`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, with values from the vault `.env`
(`RESTAURANT_ORDERING_PROD_` prefix). Never paste values into tickets, logs or docs.

GitHub production-environment secrets (`AZURE_CLIENT_ID_PROD`, per-frontend
`AZURE_STATIC_WEB_APPS_API_TOKEN_PROD`; prod-todo 2.3) are separate: they are set in GitHub, not Azure.

## 6a. Build once, promote the same backend package

`promote.yml` deploys the dev-**built** backend artifact for a given commit into each
environment; the backend build is never re-run per environment. Settings and secrets always come
from the target environment (Azure app settings / GitHub environment secrets), never baked into
or sourced from the build itself. The three frontends are the exception: see section 6b.

## 6b. Production frontend builds (storefront, admin, superadmin)

Unlike the backend, all three frontends are static bundles, but none bakes in environment values:
rs-storefront, rs-admin and rs-superadmin build once and read `/config.json` at runtime, so
production reuses the dev-built artifact and only its `config.json` is production-specific. The check that nothing from dev leaked is row 14 of the evidence table (section 11).

## 7. Email before the legal takedown timer — hard go-live ordering rule

The daily `legalTakedown` timer (`src/functions/legal/legalTakedownTimer`, 03:00 UTC) runs
**unconditionally** once the Function App is deployed; no feature flag gates it. With prod's
default `EMAIL_TRANSPORT=log` (until `enableAcsEmail` is flipped to true) a takedown notice is
only logged, never delivered.

Therefore: do **not** set `enableAcsEmail = true` in `main.prod.bicepparam`, and do **not** open
sign-ups to real restaurants, until kanban task t_4b8ab81d is complete: production ACS email with a
custom domain DNS-verified and the sender tested end to end (order confirmation, invoice PDF,
legal-deadline warning, takedown notice, content-report acknowledgement), SPF/DKIM passing and
mail not landing in spam. This is a rule, not a suggestion.

## 8. Post-deploy checks

```bash
az functionapp show -g rg-restaurant-ordering-system-prod -n restaurant-ordering-system --query state -o tsv   # Running
az lock list -g rg-restaurant-ordering-system-prod -o table        # cosmos-delete-lock, CanNotDelete, on the Cosmos account
az cosmosdb sql container list -g rg-restaurant-ordering-system-prod \
  -a restaurant-ordering-system-db-prod -d restaurant-ordering-system-db --query "[].name" -o tsv   # 17, matching infra/live-containers.json
scripts/alerts/apply-alerts.sh prod                                  # specs §20 "Monitoring alerts"
```

## 9. Known untested paths / open items before go-live

Source: `~/HermesWorkspace/Reports/e2e-walkthrough/BICEP-VS-DEV-2026-12-03.md`. The template was
checked only by a read-only `what-if` against **dev** on 2026-12-03. It is a clean-slate design,
**not** an exact copy of dev. A throwaway-group rehearsal **did** run on 2026-12-03 in
`rg-speiseland-rehearsal` (§12/§12a) and its second deploy succeeded, but **production itself has
still never been deployed to**. The items below, plus the "not proven" list in §12a (live traffic,
secrets end to end, email, Stripe, sign-in), are still open. Never apply this template to dev as is (it would create a
second hosting plan and move the Function App).

- **Deployment storage via managed identity** (instead of dev's connection string): the rehearsal's second deploy showed the Function App reaches `Running` and loads the package through identity-based deployment storage (§12a), so this is no longer fully untested. Production itself is still unproven, and the package-publish anomaly from §12a (502s from `az functionapp deploy --type zip`) is unresolved.
- **`records-archive` immutability policy** does not exist in dev and will be created fresh in prod. Locking is **irreversible**: confirm the 2922-day (8-year) retention figure first (prod-todo 4.4).
- **Cosmos auto-failover** with `Continuous30Days` is untested (dev's account is on Continuous30Days with auto-failover on; the template has failover off). Open item, not assumed fine. Decided: failover stays off in the template (single region, no benefit from auto-failover without a second region to fail over to); this is deliberate, not an oversight.
- **Web PubSub — moot.** The feature and its template resource were removed 2026-12-03, so the network ACL question is gone. The **dev** Web PubSub resource (`restaurant-ordering-system-wps-dev`) is an orphan Manish will delete by hand; nothing is left to decide for prod.
- **Identity role assignments** (Cosmos data read, storage) are new vs dev; the Function App cannot read Cosmos without them, so verify the first deploy creates them.
- **App settings** are replaced wholesale on every deploy (step 5/6).

## 10. Rollback

Production is never torn down once it holds data: deleting the Cosmos account destroys its
continuous backups (and the delete lock now blocks it anyway). Rollback means re-promoting a
previous tag through `promote.yml`, never deleting the environment.

## 11. Go-live evidence

Nothing on this list counts as "done" without a named piece of evidence recorded next to it
(command output, screenshot, or test order reference). Ticking "Done" without evidence is not allowed.

**Confidence ladder.**
- After the template tidy-up (current state): only about 50% confidence the template builds and works in production. It has never been deployed anywhere, and several code paths (identity-based deployment storage, the Cosmos delete lock/removal cycle, the archive-container immutability policy, Entra admin consent in a brand-new tenant) exist nowhere else and are untested.
- After a throwaway-group rehearsal (sections 4/5 of this runbook, run once and torn down): about 80%.
- After a friendly-restaurant dry run (one real restaurant, full flow): enough confidence for a soft launch.

**Still scares us after the rehearsal** (even at 80%):
1. Identity-based deployment storage: first real app-package deploy through managed identity, never exercised before.
2. Email deliverability: new sending domain; SPF/DKIM/DMARC and spam placement are unproven until a real inbox is tested.
3. Live Stripe: first real money movement on this platform account; refund path untested live.
4. The new production Entra tenant: separate tenant, EU data location; app registrations and admin consent done once only, in dev.
5. The unattended daily `legalTakedown` timer: runs unconditionally once deployed; first real run is unsupervised unless watched.

| Item | Risk | Evidence required | Where to get it | Who | Done (date + link or note) | Rollback |
|---|---|---|---|---|---|---|
| 1. Template builds | Template doesn't compile | Saved stdout of `az bicep build`, `build-params`, `lint`, all clean (§2) | Local shell, output redirected to a log file | Manish | | n/a (nothing deployed) |
| 2. Rehearsal in a throwaway group | Deploy fails, or a resource is wrong/missing in a way dev never caught | What-if reviewed before apply; deploy succeeds; 17 Cosmos containers present, diffed against `infra/live-containers.json` (saved list); delete lock present, then removed before teardown; `records-archive` exists and is UNLOCKED (no immutability policy) before teardown; group absent from `az group list`. Note: the first real rehearsal (2026-12-03) failed even though build/lint/what-if all passed — see §12; a clean what-if is not sufficient evidence for this row, only a successful real deploy is. | Runbook §4, group `rg-speiseland-prod-dryrun` | Manish | | Delete the throwaway group (only place teardown is fine: no real data) |
| 3. Function App starts with identity-based deployment storage | Managed-identity deployment storage (new vs dev) fails or app never starts | First app-package deploy succeeds; `az functionapp show --query state` = `Running`; `az functionapp function list` non-empty | Runbook §8 post-deploy checks | Manish | | Re-promote the previous working tag via `promote.yml` |
| 4. Cosmos access works (key-based for now) | `COSMOS_DB_KEY` missing/wrong or role misconfigured; API can't read/write | `COSMOS_DB_KEY` confirmed set (name only, never the value); one real read and one real write through the API on a non-destructive endpoint, responses captured | Runbook §6; manual API smoke test | Manish | | Re-apply the previous known-good app settings |
| 5. Secrets present | A required app setting is missing; app fails at runtime | Every setting name in `infra/README.md` ("Creating a new environment", point 1) present via `az functionapp config appsettings list --query "[].name"` (names only); `STAFF_JWT_SECRET` present | Runbook §6 | Manish | | Re-run the `appsettings set` command from the vault `.env` |
| 6. Sign-in (production Entra tenant) | Wrong tenant, missing admin consent, or no `email` claim breaks every sign-up | Prod tenant separate from dev, EU data location; app registrations for admin, superadmin, storefront as applicable; tenant-wide admin consent (specs §20); decoded test token (offline decoder) shows `email`, `ver` 2.0, expected `iss` and `aud` per issuer; a dev/wrong-audience token is refused by the prod API; one real sign-in per app (admin owner, superadmin; the storefront has no sign-in); no consent screen for a new owner | `infra/PROD-SIGNIN-GUIDE.md` (steps A to F; checks in §E) | Manish | | Fix app registration/consent; sign-in itself has nothing destructive to roll back |
| 7. Email before the legal takedown timer (t_4b8ab81d) | Takedown notices or customer email vanish (log-only transport) or land in spam | Sender domain verified: SPF, DKIM, DMARC all passing; one real test email arrived in a real inbox, NOT in spam; recorded BEFORE `legalTakedown` is enabled (ordering enforced manually, see item 11) | ACS Email domain verification blade; a real mailbox | Manish | | Set `enableAcsEmail` back to `false` (transport reverts to log-only) |
| 8. Stripe live | Key scope too broad, or money path unproven live | Restricted key with exactly the permissions in specs §8; code's refusal of an unrestricted `sk_live_` key confirmed (attempt + rejection logged); two live webhooks, each with its own signing secret (platform + Connect); one real small order placed and captured; one real refund | Stripe dashboard (live mode); a real low-value test order | Manish | | Revoke the restricted key, switch `STRIPE_SECRET_KEY` back to the sandbox key (takes new orders offline; captured orders untouched) |
| 9. Alerts | Outage or cost spike goes unnoticed | Action group applied first, then the four prod alerts (`scripts/alerts/apply-alerts.sh prod`); rules read back (`az monitor` list, saved output); one test alert fired and notification received | Runbook §8; Azure Monitor | Manish | | Idempotent re-apply of `apply-alerts.sh`; no destructive rollback needed |
| 10. Backup / restore | Restore never exercised; retention/lock decisions irreversible | 30-day point-in-time restore drill run once on prod after it holds real data; `archive` export script run once, output checked; retention fixed at 2922 days (8 years, decided 2026-12-03); immutability LOCK on `records-archive` ONLY after the tax adviser confirms the figure (t_d9bdf156), never before | Cosmos restore blade; archive export script; t_d9bdf156 comment thread | Manish | | None once locked (irreversible by design); before the lock nothing is at risk |
| 11. Takedown timer enabled | Unattended daily timer runs before email works (notices dropped), or wrongly takes a restaurant offline unwatched | Enabled only after item 7 is evidenced done; first scheduled run observed in the Function App log, confirming no restaurant wrongly taken offline | Function App log stream / Application Insights, morning after first enablement | Manish | | Disable the timer (flag or function-level); manually check any restaurant it actioned |
| 12. Friendly-restaurant dry run | Full real-world flow has never run end to end | One real restaurant through onboarding, menu setup, Stripe Connect, real order, real refund, invoice, confirmation email, and owner's explicit acceptance of the three legal documents (terms/takedown/content policy per specs); evidence noted per step | Production, one cooperative restaurant | Manish | | Pause that restaurant's shop (owner-visible toggle); test order/refund nets to zero |
| 13. Rollback (general) | Not covered by per-row notes | n/a (documents policy, not an event) | Runbook §10 "Rollback" | Manish | | Standing rule: re-promote the previous tag via `promote.yml`, or switch the specific setting/flag back, or use the relevant restore point; production is never torn down once it holds data, whichever row failed |
| 14. Production frontend builds are prod-only (no dev leakage) | A dev-built frontend is shipped to production, leaking dev infrastructure identifiers/URLs client-side | `grep -r` the built production output of storefront, admin and superadmin for the dev API host `restaurant-ordering-system-dev`, the dev Entra tenant/client ids, and the literal string `localhost`: ZERO hits across all three apps' built files | `infra/scripts/check-prod-build-leakage.sh <dist-dir> [dev-id...]` on each app's build output dir (`dist/`) after a production build, before any deploy (§6b, §13) | Manish | | n/a; re-run the production build with correct `VITE_*` values and redeploy |
| 15. Stripe embedded onboarding and checkout work on the DEPLOYED site (not only locally) | CSP or other deployed-only config silently blocks Stripe Connect onboarding or checkout card payment that worked fine in local dev (no CSP there) | On the deployed dev site: open the Stripe onboarding modal on an unconnected shop and confirm `connect.js` loads with no CSP console error and the embedded onboarding UI renders; separately, place one real test order through checkout and confirm the Payment Element loads and the test card payment succeeds, with no CSP console errors | Deployed dev admin (`black-beach-003798903.6.azurestaticapps.net`) and deployed dev storefront, browser console | Manish | | n/a (CSP addition only; revert the `staticwebapp.config.json` CSP change if it ever needs narrowing) |
| 16. Storefront HTML pages (`/`, `/shops/*`, `/legal/*`) carry CSP/X-Frame-Options/X-Content-Type-Options/Referrer-Policy on the DEPLOYED site, and the paid test order passes with no CSP violation | The storefront's shell Function served these pages with none of the configured security headers (`staticwebapp.config.json`'s `globalHeaders` only applies to static files, never to the managed Function) — only fixed in code as of this row; never checked live until this row is evidenced | `curl -sI` against the deployed dev storefront on `/` and `/shops/ma-pasta` shows all four header names; rs-e2e `tests/customer/order.live.spec.mjs` green (it already asserts no CSP violation at the payment step) | Deployed dev storefront (`salmon-mushroom-015326603.2.azurestaticapps.net`); rs-e2e README "Post-deploy check: one paid test order" | Manish (push + curl); tester (rs-e2e run) | | n/a (header addition only; revert `api/src/lib/securityHeaders.js` / `staticwebapp.config.json` globalHeaders if it ever needs narrowing) |
| 17. Paid test order on the deployed site passes (dev), and again on production with a live restaurant using a real card and refund, not this test | The paid-order path (config, Stripe key, CSP, webhook-driven confirmation, invoice PDF) silently breaks only on the deployed site, the way row 15's CSP issue did | rs-e2e `tests/customer/order.live.spec.mjs` green against the deployed dev storefront (`CUSTOMER_URL` + both opt-ins, see rs-e2e README "Post-deploy check: one paid test order"). For production, this exact automated spec must NOT be pointed at prod: instead a human places one small real order on a real, cooperating restaurant with a real card and issues a real refund (see §11 row 12 "Friendly-restaurant dry run" and §9 item 3 "Live Stripe") | rs-e2e README post-deploy-check section; for prod, Runbook §11 row 12 / row 8 | Manish (or whoever runs the post-deploy check); automation: tester (rs-e2e CI/manual run) | | n/a (read/verify-only check; no destructive action) |

## 12. Found by the rehearsal 2026-12-03

The first REAL (non-what-if) rehearsal deployment, in throwaway group `rg-speiseland-rehearsal`,
found two template bugs that `az bicep build`, `build-params`, `lint` and `what-if` ALL passed —
only the real deploy exposed them. **Validate and what-if are not enough**; only an actual deploy
proves a template, which is exactly why this rehearsal step exists.

1. **16 of 17 Cosmos containers failed** with `BadRequest "One of the specified inputs is invalid"`.
   Cause: `cosmosContainers`'s `resource` object had `uniqueKeyPolicy`/`indexingPolicy`/`defaultTtl`
   set to Bicep's `null` literal when a container didn't use that property, instead of omitting the
   property entirely. ARM rejects a present-but-null property at deploy time even though build/lint/
   what-if accept it. Fixed by composing the `resource` object with `union()` so each optional
   property is included only when it has a real value, never present as `null`.
2. **`ConcurrentFederatedIdentityCredentialsWritesForSingleManagedIdentity`** on the deployment
   identity: `githubCredential` and `githubCredentialImmutable` are both children of the same
   `identity` resource and ARM wrote them in parallel. Fixed with `dependsOn: [ githubCredential ]`
   on `githubCredentialImmutable` so the two writes serialize.
3. Tearing down the throwaway group also showed the Cosmos `CanNotDelete` lock blocks deleting
   containers and the database inside the account, not only the account itself — remove the lock
   first (`infra/README.md`, "Cosmos delete lock") before deleting anything under the account,
   including during a rehearsal teardown.

Both fixes are in `infra/main.bicep`; see git history for this section's companion commit.

## 12a. Rehearsal result 2026-12-03

Outcome of the rehearsal in `rg-speiseland-rehearsal` (since deleted):

- `az bicep build`/`build-params`/`lint` and `what-if` all passed, but the **first real
  deployment failed** (the two bugs in §12, fixed in a companion commit).
- The **second deployment succeeded**, in about 2 minutes.
- Confirmed after deploy: 17 Cosmos containers matching `infra/live-containers.json`; the Cosmos
  delete lock present; `records-archive` confirmed **unlocked**, with the 8-year (2922-day)
  retention figure set; the Function App (identity-based deployment storage, not a connection
  string) reached `Running` and loaded the app package from that storage; both federated
  credentials (`githubCredential` and `githubCredentialImmutable`) were created, so the
  race-condition fix held.

**Not proven by this rehearsal** (a limitation, not a success): live traffic, secrets (real
values were not exercised end to end), email, Stripe, sign-in.

**Package publish anomaly.** The first publish used `az functionapp deployment source config-zip`
and worked. Two later attempts with `az functionapp deploy --type zip` each returned a 502 from
the SCM (Kudu) endpoint; the cause is unexplained and unresolved. Production deploys go through
the CI action in `promote.yml`, which this rehearsal did **not** exercise. So the 502s are a
noted anomaly, not a blocker, but not something to assume is fixed.

## 13. Frontend promotion

### Per-app mechanism

| App | Promotion mechanism | What actually happens | Source refs |
|---|---|---|---|
| rs-storefront | `promote.yml` does **not** rebuild: it downloads the dev-built `dist-<sha>` artifact and deploys it with a production `config.json` (`environment: production`) | Finds the dev run that tested the released commit by SHA, downloads its artifact with `actions/download-artifact@v4`, writes `dist/config.json` from the `production` `VITE_API_BASE_URL` / `VITE_STRIPE_PUBLIC_KEY` variables, runs the guards on that file, deploys. No `npm ci` or `npm run build`; the bundle holds no environment values and reads `/config.json` at runtime. | `.github/workflows/promote.yml` ("Download the dev-built artifact", "Write dist/config.json ..." steps); `src/config/runtimeConfig.ts` |
| rs-admin | Same as storefront: does **not** rebuild; downloads the dev-built `dist-<sha>` artifact and deploys it with a production `config.json` (`environment: production`) | Finds the dev run that tested the released commit, downloads its artifact, writes `dist/config.json` from the `production` `VITE_*` variables (7 keys, prefix dropped), runs the guards on that file, deploys with the SWA CLI (same as dev). No checkout, `npm ci` or build; there is no `api/` Function. | `.github/workflows/promote.yml` ("Download the dev-tested artifact", "Write dist/config.json ..." steps); `src/config/runtimeConfig.ts` |
| rs-superadmin | Same as storefront/admin: does **not** rebuild; downloads the dev-built `dist-<sha>` artifact and deploys it with a production `config.json` (`environment: production`) | Finds the dev run that tested the released commit, downloads its artifact, writes `dist/config.json` from the `production` `VITE_*` variables (6 keys, prefix dropped), runs the guards on that file (`scripts/check-production-superadmin-config.sh`, fetched by a sparse checkout of `scripts/` only), deploys with the SWA CLI. No `npm ci` or build. | `.github/workflows/promote.yml` ("Download the dev-tested artifact", "Write dist/config.json ..." steps); `src/config/runtimeConfig.ts` |

### Required `VITE_*` variables (`production` GitHub environment) and current guards

| App | Required variables | Guards in `promote.yml` today |
|---|---|---|
| rs-storefront | `VITE_API_BASE_URL`, `VITE_STRIPE_PUBLIC_KEY` (unchanged names; now written into the generated `dist/config.json` as `API_BASE_URL` / `STRIPE_PUBLIC_KEY`, not baked into a build) | The guards run against that generated `config.json`, not build-time env: both non-empty; `API_BASE_URL` must be `https://` and not contain `-dev` or `localhost`; `STRIPE_PUBLIC_KEY` must start with `pk_live_`. Automatic promotion gated by repo variable `PROD_DEPLOY_ENABLED == 'true'` (present, confirmed). |
| rs-admin | `VITE_MSAL_CLIENT_ID`, `VITE_MSAL_TENANT_ID`, `VITE_MSAL_TENANT_NAME`, `VITE_MSAL_API_SCOPE`, `VITE_API_BASE_URL`, `VITE_SHOP_BASE_URL`, `VITE_STRIPE_PUBLISHABLE_KEY` | All seven must exist on the `production` environment (all public, non-secret values), each written into the generated `dist/config.json` as the name without `VITE_`. Guards run against that file: all seven non-empty; `API_BASE_URL` must be `https://` and contain neither `-dev` nor `localhost`; `SHOP_BASE_URL` must be `https://` and not contain `-dev`; `STRIPE_PUBLISHABLE_KEY` must start with `pk_live_`; `MSAL_TENANT_ID` / `MSAL_CLIENT_ID` must differ from the dev environment's, compared against **repo-level variables `DEV_MSAL_TENANT_ID` and `DEV_MSAL_CLIENT_ID`, which a human must create** (the guard fails closed if they are unset). `PROD_DEPLOY_ENABLED` gate present. |
| rs-superadmin | `VITE_MSAL_CLIENT_ID`, `VITE_MSAL_TENANT_ID`, `VITE_MSAL_TENANT_NAME`, `VITE_MSAL_API_SCOPE`, `VITE_MSAL_AUTHORITY`, `VITE_API_BASE_URL` (all public, no secrets), plus **repository** variable `DEV_MSAL_CLIENT_ID` | All six variables must exist on the `production` environment, each written into `dist/config.json` as the name without `VITE_`. Guards run against that file: all six keys non-empty, **including `MSAL_AUTHORITY`, which is required and must start with `https://login.microsoftonline.com/`**; `API_BASE_URL` must be `https://` and contain neither `-dev` nor `localhost`; `MSAL_CLIENT_ID` must differ from the dev value in `DEV_MSAL_CLIENT_ID` (the tenant id is allowed to match dev: production shares dev's workforce tenant and the API rejects a token whose audience is not production's client id), **which Manish must create on rs-superadmin before the first production promotion** (the guard fails closed if unset). `PROD_DEPLOY_ENABLED` gate present. |

### What a human must create in GitHub before the first production promotion (per app)

1. `AZURE_STATIC_WEB_APPS_API_TOKEN_PROD`: environment secret on each app repo's `production`
   environment. Value = that app's **production** Static Web App deployment token, from the Azure
   portal (Static Web App -> Overview -> "Manage deployment token") or
   `az staticwebapp secrets list --name <prod-swa-name> --query properties.apiKey -o tsv`.
   Never paste the value into a ticket, log, chat or this doc.
2. `PROD_DEPLOY_ENABLED`: repository (or `production` environment) variable, value `true`. Every
   app's `promote.yml` (storefront, admin, superadmin) now has this gate.
3. The app-specific `VITE_*` variables from the table above, on the `production` environment:
   `gh variable set <NAME> --env production -R <repo> --body <value>`. Not secret, but they must
   be the correct per-app **production** values, never dev values.

### Post-build leakage check

Run `infra/scripts/check-prod-build-leakage.sh <dist-dir> [dev-id...]` against each app's
production build output before it is deployed (or as retroactive evidence against an artifact
already produced). It greps for the dev host fragment `-dev`, `localhost` and the Stripe test-key
prefix `pk_test_` unconditionally, plus any extra literal strings passed in; pass the dev Entra
client id and tenant id, read live via `gh variable get VITE_MSAL_CLIENT_ID --env dev -R <repo>`
(never hard-coded). Exits 1 and names the offending file(s) and pattern(s) if anything is found;
exits 0 otherwise. This is the mechanism backing §11 row 14's evidence requirement.

### When custom domains are added later (list only, not done here)

- Update backend app settings `ADMIN_APP_URL` and `STOREFRONT_BASE_URL` to the custom domains.
- Update the backend's CORS allow-list to include the custom domains.
- Update Entra app registration redirect URIs (admin + superadmin) to the custom domains.
- Update Stripe Connect/Checkout return URLs to the custom domains.
- Re-point the `VITE_*` production variables (and any DNS/Azure custom-domain binding) before
  those backend/Entra/Stripe changes go live, so there is no window where the new domain is live
  but these targets still point at the azurestaticapps.net/azurewebsites.net defaults.

## 14. Production deployed 2026-12-04

Deployed by the operator's approval, from `main.bicep` + `main.prod.bicepparam`, into
`rg-restaurant-ordering-system-prod` (Germany West Central). Two deployments:

1. `prod-initial-2026-12-04` **failed partway**: Azure refused the admin and superadmin static sites
   ("maximum number of static sites with Free sku allowed in a subscription is 10"). In practice the
   cap is per region: West Europe already held 10 Free sites (3 restaurant dev, 6 copyshop, plus the
   new storefront). The Function App was not created because it needs the sites' hostnames (CORS,
   `ADMIN_APP_URL`, `STOREFRONT_BASE_URL`). Everything else had been created and was left in place.
2. The operator deleted the three **copyshop prod** static sites (no traffic in 60 days; the copyshop prod
   API, database and storage were not touched) and `prod-initial-2026-12-04b` completed in about 1 min 21 s.
   Lesson: run `az staticwebapp list` and count Free sites per region before any deploy that creates sites.

Verified afterwards (read-only): Function App `restaurant-ordering-system` Running, HTTPS only,
user-assigned identity attached, **no code package deployed yet**; 17 Cosmos containers; `cosmos-delete-lock`
CanNotDelete; blob containers `app-package`, `product-media`, `records-archive`; `records-archive` immutability
policy 2922 days **Unlocked**; federated credentials `github-prod` and `github-prod-immutable`; three static
sites on the Free plan; app settings present by name (no secrets yet: `COSMOS_DB_KEY`, `STORAGE_ACCOUNT_KEY`,
`ENTRA_*`, `WORKFORCE_*`, `STRIPE_*`, `STAFF_JWT_SECRET`, `VAPID_*` are still to be set, section 6);
`EMAIL_TRANSPORT=log`; `ENABLE_TEST_CLOCK_ROUTES=false`. The template also creates the email service and
Communication Services parent resources (no domain, nothing sends).

Default hostnames (use for the Entra redirect URIs in `PROD-SIGNIN-GUIDE.md`, option (a)):
storefront `purple-ground-006807703.6.azurestaticapps.net`, admin `gentle-stone-0d22de303.3.azurestaticapps.net`,
superadmin `jolly-rock-0a2412903.5.azurestaticapps.net`.

GitHub: `AZURE_STATIC_WEB_APPS_API_TOKEN_PROD` is set on the `production` environment of the three frontend
repos (2026-12-04). `AZURE_CLIENT_ID_PROD` (backend) is deliberately **not** set yet: the `production`
environment has one required reviewer, but the order stays infra, then secrets, then code. `PROD_DEPLOY_ENABLED`
is unset, so no frontend promotion runs.


### 14a. Production sign-in created 2026-12-04 (Claude, on Manish's instruction)

- **Customer (owner) sign-in:** External ID tenant `speiselandprod` (Europe, DE) created through the Azure REST
  API, resource group `rg-restaurant-ordering-auth-prod` (do not delete it: it deletes the tenant). API app
  `Speiseland Owner API (prod)` and browser app `Speiseland Admin (prod)`, consent and the sign-up flow
  `speiseland-susi`, all built by `infra/scripts/entra-prod-customer.py` and compared read-only with dev.
- **Superadmin (workforce) sign-in:** in dev's workforce tenant, API app `Speiseland API (prod)` (scope
  `access_as_user`, token v2, the three `Platform.*` roles) and browser app `Speiseland Superadmin (prod)`;
  consent as dev; `Platform.Owner` assigned to the operator. Built by `infra/scripts/entra-prod-workforce.sh`.
- Both dev setups are two apps (API app + browser app), and production copies that; see `PROD-SIGNIN-GUIDE.md`
  sections B and C for which id goes where (`ENTRA_CLIENT_ID` and `WORKFORCE_API_CLIENT_ID` are the **API**
  apps' ids; `VITE_MSAL_CLIENT_ID` is the **browser** app's id).
- GitHub `production` environment variables set on rs-admin (`VITE_MSAL_TENANT_ID`, `_TENANT_NAME`, `_CLIENT_ID`,
  `_API_SCOPE`, `VITE_SHOP_BASE_URL`) and rs-superadmin (`VITE_MSAL_TENANT_ID`, `_TENANT_NAME`, `_CLIENT_ID`,
  `_API_SCOPE`, `_AUTHORITY`). Still missing on rs-admin: `VITE_STRIPE_PUBLISHABLE_KEY` (the promote guard
  requires a **live** `pk_live_` key, so the admin cannot be promoted until live Stripe exists).
- Not yet done: the production Function App's secret settings (section 6), and every check in the guide's
  section E (they need a real sign-in and a deployed API).
