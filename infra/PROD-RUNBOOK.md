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
`ENTRA_TENANT_ID`, `ENTRA_CLIENT_ID`, `ENTRA_TENANT_NAME`, `STRIPE_SECRET_KEY`,
`STRIPE_WEBHOOK_SECRET`, `STRIPE_CONNECT_WEBHOOK_SECRET`, `STAFF_JWT_SECRET`, `VAPID_PUBLIC_KEY`,
`VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, with values from the vault `.env`
(`RESTAURANT_ORDERING_PROD_` prefix). Never paste values into tickets, logs or docs.

GitHub production-environment secrets (`AZURE_CLIENT_ID_PROD`, per-frontend
`AZURE_STATIC_WEB_APPS_API_TOKEN_PROD`; prod-todo 2.3) are separate: they are set in GitHub, not Azure.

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
curl -s https://restaurant-ordering-system.azurewebsites.net/api/shops/<shopId>/realtime/negotiate            # url must be a wss:// URL, not null
az lock list -g rg-restaurant-ordering-system-prod -o table        # cosmos-delete-lock, CanNotDelete, on the Cosmos account
az cosmosdb sql container list -g rg-restaurant-ordering-system-prod \
  -a restaurant-ordering-system-db-prod -d restaurant-ordering-system-db --query "[].name" -o tsv   # 17, matching infra/live-containers.json
scripts/alerts/apply-alerts.sh prod                                  # specs §20 "Monitoring alerts"
```

A `null` negotiate URL means the realtime settings (VAPID / `WEB_PUBSUB_CONNECTION_STRING`) are
missing; it fails silently (see `infra/README.md`).

## 9. Known untested paths / open items before go-live

Source: `~/HermesWorkspace/Reports/e2e-walkthrough/BICEP-VS-DEV-2026-12-03.md`. The template was
checked only by a read-only `what-if` against **dev** on 2026-12-03. It is a clean-slate design,
**not** an exact copy of dev, and has **never been deployed anywhere**. **No rehearsal (not even
`what-if`) has run against a throwaway resource group yet**, and none may run until Manish approves
it in kanban task t_b5358fd5's comments. Never apply this template to dev as is (it would create a
second hosting plan and move the Function App).

- **Deployment storage via managed identity** (instead of dev's connection string) is untested end to end; the first deploy proves it.
- **`records-archive` immutability policy** does not exist in dev and will be created fresh in prod. Locking is **irreversible**: confirm the 2922-day (8-year) retention figure first (prod-todo 4.4).
- **Cosmos auto-failover** with `Continuous30Days` is untested (dev's account is on Continuous30Days with auto-failover on; the template has failover off). Open item, not assumed fine.
- **Web PubSub network ACL — OPEN DECISION for the owner.** Dev restricts it with a `Deny` default ACL plus IP allow-rules; the template creates **no** ACL. This runbook does not decide which is right for prod. Decide before go-live.
- **Identity role assignments** (Cosmos data read, storage) are new vs dev; the Function App cannot read Cosmos without them, so verify the first deploy creates them.
- **App settings** are replaced wholesale on every deploy (step 5/6).

## 10. Rollback

Production is never torn down once it holds data: deleting the Cosmos account destroys its
continuous backups (and the delete lock now blocks it anyway). Rollback means re-promoting a
previous tag through `promote.yml`, never deleting the environment.
