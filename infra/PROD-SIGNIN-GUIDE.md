# Production sign-in guide (Microsoft Entra)

For Manish. Plain English, numbered steps. Nothing here contains a secret: only names of values and
where they go. Every step is tagged with how well it is backed:

- **(verified against code: file)**: I read that file and the fact holds.
- **(from specs.md only, unverified against code)**: the project spec says so; no code to check.
- **(Microsoft Learn: url)**: I am not certain of the exact portal clicks, so the goal is stated and
  the official page is linked. Portal layouts change; follow the page.

Section D is the table of every value and where it ends up. Section E is the check after you are done.

Why there are two kinds of sign-in:

- **Restaurant owners and staff** sign in to the **admin app** through a *customer* tenant
  (Entra External ID, "CIAM"). Section A and B.
- **Platform staff (you)** sign in to the **superadmin app** through a *workforce* tenant (ordinary
  Microsoft Entra ID). Section C.
- **Diners using the storefront do not sign in at all.** I searched the whole `rs-storefront` repo
  for "msal" (case-insensitive, excluding `node_modules`, `.git`, `dist`): the only hit is
  `README.md`, which says "Diners don't sign in, so there's no MSAL configuration here." So the
  storefront needs **no** Entra app registration.

---

## A. Create the production External ID tenant

> **The data location must be Europe. It cannot be changed after the tenant is created.**

**Done 2026-12-04** (Claude, on Manish's instruction): the tenant `speiselandprod` exists
(`speiselandprod.onmicrosoft.com`, display name Speiseland, data location Europe, country DE,
billed per monthly active user). It was created through the documented Azure REST API for
external tenants (Preview; Microsoft: https://learn.microsoft.com/en-us/entra/external-id/customers/azure-rest-api-operations-tenant-management),
not the portal. Its Azure resource lives in resource group `rg-restaurant-ordering-auth-prod`
(dev's is `rg-restaurant-ordering-auth`). **Do not delete that resource group or the resource:
deleting it deletes the tenant and every owner account in it.**

The request, for the record or a rebuild (the name is the `.onmicrosoft.com` prefix, at most 26
letters and digits, unique worldwide, **permanent**):

```bash
az group create -n rg-restaurant-ordering-auth-prod -l germanywestcentral
az rest --method PUT --headers Content-Type=application/json \
  --url "https://management.azure.com/subscriptions/<subscription-id>/resourceGroups/rg-restaurant-ordering-auth-prod/providers/Microsoft.AzureActiveDirectory/ciamDirectories/speiselandprod?api-version=2023-05-17-preview" \
  --body '{"location":"Europe","sku":{"name":"Standard","tier":"A0"},"properties":{"createTenantProperties":{"displayName":"Speiseland","countryCode":"DE"}}}'
```

It returns while still provisioning; poll the same URL with GET until `provisioningState` is
`Succeeded` (took about a minute). The portal route (Microsoft:
https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-create-external-id-tenant)
gives the same result. Values to keep: the tenant ID → `ENTRA_TENANT_ID`; the name `speiselandprod` →
`ENTRA_TENANT_NAME` (the backend uses the tenant ID as the issuer subdomain and the name for the
key-fetch URL, verified against code: `src/infrastructure/auth/trustedIssuers.ts` lines 27 to 38).

---

## B. Production customer sign-in apps (admin app): two registrations, mirroring dev

Dev's customer side is **two** app registrations, read back from the live dev customer tenant on
2026-12-04 (read-only Graph). Production copies that shape (the storefront needs none, see top):

| Dev app | Role | What it holds |
|---|---|---|
| `restaurant-ordering-system-api-dev` | the **API** app (the token audience) | Application ID URI `api://<own client id>`, one scope `api.access`, token version 2, optional claim `email` on the **access** token. No redirect URIs. |
| `restaurant-ordering-system-admin-dev` | the **browser** app (rs-admin signs in with it) | Platform Single-page application with the redirect URIs, token version 2, optional claim `email` on the **ID** token, requests Graph `openid` and `offline_access` plus the API scope. |

Backend `ENTRA_CLIENT_ID` is the **API** app's id; rs-admin `VITE_MSAL_CLIENT_ID` is the **browser**
app's id; rs-admin `VITE_MSAL_API_SCOPE` is `api://<API app id>/api.access` (checked against dev's
live `config.json` and the dev Function App settings; `trustedIssuers.ts` checks `aud` against
`ENTRA_CLIENT_ID`). The tenant-wide consent dev holds: Graph `openid offline_access` and
`api.access`, both `AllPrincipals`.

**Done 2026-12-04** (Claude, on Manish's instruction) with `infra/scripts/entra-prod-customer.py`
(ran once successfully; refuses to run if the apps already exist):

- `Speiseland Owner API (prod)`: the API app as above.
- `Speiseland Admin (prod)`: the browser app, redirect URI = the admin production site's origin
  (default Azure hostname; the app signs in with `redirectUri: window.location.origin`, verified
  against code: rs-admin `src/config/msalConfig.ts` line 15, so it must be exactly the origin).
- Enterprise applications, tenant-wide admin consent for both grants, and the sign-up/sign-in
  flow `speiseland-susi`: email with password, sign-up allowed, collecting `email` (hidden, required)
  and `displayName` ("Your name", required), creating members, attached to the browser app only
  (dev's flow also lists a leftover superadmin app, which production does not need).

Read back afterwards and compared with dev: both apps on token v2, the `email` claims on the right
tokens, scope `api.access`, grants as above, flow as above.

**When a custom domain is added later**, add that origin to the browser app's redirect URIs (list in
`infra/PROD-RUNBOOK.md` section 13). Production keeps no localhost redirect.

**Still unverified until a real sign-in:** that a new owner can sign up and reach the admin (checklist
E.3), that no consent screen appears (E.4), and that the access token really carries `email`
(E.1). Reading the configuration back is not the same as a token.

---

## C. Production superadmin (workforce) app registration

### Decided: same workforce tenant as dev

Production needs its own superadmin **app registration** (own client id and own app roles, never
dev's). **Decided: production uses the same workforce tenant as dev**; only a new app registration
is needed. The API checks both issuer and audience (`trustedIssuers.ts`), so a dev superadmin token
(dev client id as `aud`) is rejected by production even though the tenant is identical.

`promote.yml`'s guard has been updated (rs-superadmin `scripts/check-production-superadmin-config.sh`)
to require only that the client id differs from `DEV_MSAL_CLIENT_ID`, and to require
`MSAL_AUTHORITY` to be set to the `https://login.microsoftonline.com/<workforce-tenant-id>` form (it
is no longer optional). The tenant id may equal dev's.

A brand-new workforce tenant remains an option later if platform staff identities ever need to be
isolated from dev, but it is not the current plan.

### Steps (in dev's workforce tenant): two app registrations, mirroring dev

Dev's superadmin sign-in is **two** app registrations, read back from the live dev tenant on
2026-12-04 (read-only, `az ad app show`). Production copies that shape, because it is the one
that is proven to work:

| Dev app | Role | What it holds |
|---|---|---|
| `restaurant-ordering-api-workforce` | the **API** app (the token audience) | Application ID URI `api://<own client id>`, one scope `access_as_user`, token version 2, the three app roles. No redirect URIs. |
| `restaurant-ordering-superadmin-workforce` | the **browser** app (what the sign-in page uses) | Platform Single-page application with the redirect URIs. No API, no roles of its own. |

1. **API app.** Register `Speiseland API (prod)` (this tenant only). Expose an API: Application ID URI
   `api://<its client id>`, one scope `access_as_user` (type User), and set the token version to 2
   (`accessTokenAcceptedVersion: 2`). Add the three **app roles** (step 4). No redirect URI.
2. **Browser app.** Register `Speiseland Superadmin (prod)`. Platform **Single-page application**,
   redirect URI `https://<rs-superadmin-prod-hostname>` (the origin is used as-is, verified against
   code: rs-superadmin `src/auth/msalConfig.ts` line 34). Grant it the delegated permission
   `access_as_user` on the API app and give **tenant-wide admin consent** (this tenant: Microsoft
   Graph `openid profile offline_access` plus `access_as_user`, which is what dev holds).
3. **Write down** (which id goes where matters here, see the table in section D):
   - **workforce tenant ID** → `WORKFORCE_TENANT_ID` (backend), `VITE_MSAL_TENANT_ID` (rs-superadmin);
   - **the API app's client id** → `WORKFORCE_API_CLIENT_ID` (backend). This is the token audience the
     backend checks (verified against code: `trustedIssuers.ts` lines 41 and 47);
   - **the browser app's client id** → `VITE_MSAL_CLIENT_ID` (rs-superadmin). This is the id the
     promote guard compares with `DEV_MSAL_CLIENT_ID`, which holds dev's *browser* app id (checked);
   - **scope** `api://<API app client id>/access_as_user` → `VITE_MSAL_API_SCOPE`;
   - the workforce tenant's domain name → `VITE_MSAL_TENANT_NAME` (required by rs-superadmin's
     `runtimeConfig.ts` line 23; only used for the CIAM-form fallback).

   Note: dev's own `config.json` still carries the *customer* tenant id and name in `MSAL_TENANT_ID` /
   `MSAL_TENANT_NAME` (a leftover; `MSAL_AUTHORITY` overrides them). Production uses the workforce
   tenant's values there.
4. **App roles** (on the API app; manifest, App roles → Create app role), **value exactly the role
   string** (display name is free text; dev uses "Platform Owner" and so on), allowed member type
   **Users/Groups**, enabled:
   - `Platform.Owner` (write access)
   - `Platform.Support` (write access)
   - `Platform.ReadOnly` (read-only)

   (Microsoft Learn: https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-app-roles-in-apps)
   Verified: dev's API app holds exactly these three, enabled, member type User; the names are
   hardcoded in `src/infrastructure/auth/principal.ts` lines 25 to 27. The roles count only on tokens
   from the platform (workforce) issuer: a customer-tenant token can never reach platform access.
5. **Give yourself `Platform.Owner`.** Roles are assigned on the *Enterprise application* of the
   **API app**, not on an app registration: Entra ID → Enterprise applications → `Speiseland API
   (prod)` → Users and groups → Add user/group → your account → role `Platform.Owner`.
   (Microsoft Learn: https://learn.microsoft.com/en-us/entra/identity-platform/howto-add-app-roles-in-apps)
6. Both apps need an enterprise application (service principal) in this tenant for steps 2 and 5;
   the portal creates it with the registration, `az ad app create` does not (create it with
   `az ad sp create`).

> **Callout: set `MSAL_AUTHORITY` explicitly in production.**
> Always set `VITE_MSAL_AUTHORITY` to `https://login.microsoftonline.com/<workforce-tenant-id>`
> for superadmin in production. The empty-string fallback is **not** acceptable: when it is empty the
> app derives `https://<tenantName>.ciamlogin.com/<tenantId>`, the *customer* (CIAM) form, which is
> wrong for a workforce tenant (verified against code: rs-superadmin `src/auth/msalConfig.ts`
> lines 23 to 28; the comment there says it is a leftover so deployments not yet switched over keep
> working). The promote guard now enforces this: it fails closed if `MSAL_AUTHORITY` is empty or
> does not start with `https://login.microsoftonline.com/` (for example the `ciamlogin.com` form).

---

## D. Value table

Names and destinations only. Never put real values in this file.

"Workforce" rows follow the decision in section C: they hold the same tenant id as dev.

| Value | Produced in | Backend app setting (rs-backend Function App) | GitHub `production` environment variable | Repo variable |
|---|---|---|---|---|
| Production customer (CIAM) tenant ID | A | `ENTRA_TENANT_ID` | rs-admin: `VITE_MSAL_TENANT_ID` | none |
| Production customer (CIAM) tenant name | A | `ENTRA_TENANT_NAME` | rs-admin: `VITE_MSAL_TENANT_NAME` | none |
| Admin **API** app client ID (token audience) | B | `ENTRA_CLIENT_ID` | none | none |
| Admin **browser** app client ID | B | none | rs-admin: `VITE_MSAL_CLIENT_ID` | none |
| Admin API scope URI (`api://<API app client id>/api.access`) | B | none (backend checks the audience, i.e. the client id, not the scope) | rs-admin: `VITE_MSAL_API_SCOPE` | none |
| Workforce tenant ID (same as dev's, per C) | C | `WORKFORCE_TENANT_ID` | rs-superadmin: `VITE_MSAL_TENANT_ID` | none |
| Superadmin **API** app client ID (token audience) | C.3 | `WORKFORCE_API_CLIENT_ID` | none | none |
| Superadmin **browser** app client ID | C.3 | none | rs-superadmin: `VITE_MSAL_CLIENT_ID` | none |
| Superadmin API scope URI (`api://<API app client id>/access_as_user`) | C.3 | none | rs-superadmin: `VITE_MSAL_API_SCOPE` | none |
| Superadmin authority: `https://login.microsoftonline.com/<workforce-tenant-id>` | C callout | none | rs-superadmin: `VITE_MSAL_AUTHORITY` (always set) | none |
| Workforce tenant domain name | C.3 | none | rs-superadmin: `VITE_MSAL_TENANT_NAME` | none |
| DEV's own tenant ID, for the "prod must differ from dev" guard (rs-admin only; rs-superadmin compares the client id only) | exists already (dev) | none | none | rs-admin repo: `DEV_MSAL_TENANT_ID` |
| DEV's own client ID, same guard | exists already (dev) | none | none | rs-admin repo and rs-superadmin repo: `DEV_MSAL_CLIENT_ID` (each repo holds its own dev value) |

Notes:

- The `DEV_MSAL_*` repo variables hold **dev's own** public ids (not secrets): rs-admin needs both,
  rs-superadmin needs only `DEV_MSAL_CLIENT_ID`. They are separate per app repo, and must exist **before the first production promotion** of each app, or the guard
  fails closed (specs.md §20 "Release pipeline"; `infra/PROD-RUNBOOK.md` §13).
- rs-admin also needs `VITE_API_BASE_URL`, `VITE_SHOP_BASE_URL`, `VITE_STRIPE_PUBLISHABLE_KEY`
  (seven variables in total) and rs-superadmin needs `VITE_API_BASE_URL` (six in total). Those are
  not Entra values and are covered elsewhere (`infra/PROD-RUNBOOK.md` §13).
- All `VITE_*` values are written into `config.json` at deploy time, without the prefix; the apps
  read `/config.json` at runtime (verified against code: both `src/config/runtimeConfig.ts`).
- The backend's customer and platform issuers are independent: leave the workforce settings unset and
  superadmin tokens are simply refused (verified against code: `trustedIssuers.ts` lines 40 to 49 and
  `test/infrastructure/trustedIssuers.test.ts`). The workforce settings are **required in every
  environment where superadmin must work**, dev included.

---

## E. Verification checklist after creation

Do these once production is deployed and the values from D are in place.

1. **Decode a real test access token** from each app using a **local/offline** decoder (never paste
   a token into a public website, and never into chat or a ticket). Confirm:
   - `email` claim is present (admin tokens).
   - `ver` is `2.0`.
   - `iss` has the right form (verified against code: `trustedIssuers.ts` lines 34 and 45):
     customer `https://<ENTRA_TENANT_ID>.ciamlogin.com/<ENTRA_TENANT_ID>/v2.0`;
     platform `https://login.microsoftonline.com/<WORKFORCE_TENANT_ID>/v2.0`.
   - `aud` equals the expected client id, which is the API app's id in both cases (admin: `ENTRA_CLIENT_ID`; superadmin:
     `WORKFORCE_API_CLIENT_ID`, the API app's id, which is *not* the browser app's id).
   - Superadmin only: `roles` contains `Platform.Owner` for you.
2. **Wrong-audience refusal.** Present a dev token (or any token with a different audience/issuer)
   to the **production API**; it must be refused with "Authentication required". This is enforced by
   `jwtVerify`'s issuer and audience options (verified against code: `trustedIssuers.ts`); the check
   here is only to confirm it in practice on the real prod API.
3. **One real sign-in per app:**
   - Storefront: **no sign-in exists** (diners don't sign in; see top). Nothing to test, listed so it
     is not skipped by accident.
   - Admin: sign up and sign in as a new owner.
   - Superadmin: sign in as yourself with `Platform.Owner`.
4. **No consent screen** may appear for a new owner signing up. If it does, admin consent was not
   granted, or was granted on the wrong app registration. Go back to section B (the tenant-wide consent grants).

---

## F. Appendix: read-only comparison commands

> **These commands are run by Claude together with Manish, using Manish's own `az login` session,
> never by an unattended worker, and never with credentials typed into chat. None of these print a
> secret or a token; app registration metadata (redirect URIs, scopes, claims, permissions, consent
> state, app roles) is not a secret.**

All are read-only (`show`, `list`, GET). Never `set`, `update`, `create`, `delete` or
`admin-consent`. Use them to compare dev against the new production registrations (log in to the
right tenant first: `az login --tenant <tenant-id> --allow-no-subscriptions`). Field names below are
from the Microsoft Graph application resource that `az ad app show` returns; the first run will show
the real shape, adjust the `--query` if something differs.

1. Redirect URIs, API scopes and token version (`spa.redirectUris`,
   `api.oauth2PermissionScopes`, `api.requestedAccessTokenVersion`, `identifierUris`):

   ```bash
   az ad app show --id <client-id> --query "{displayName:displayName, identifierUris:identifierUris, spa:spa, web:web, api:api}"
   ```

   Expect `api.requestedAccessTokenVersion` = `2` (this is the Graph name of the manifest's
   `accessTokenAcceptedVersion`; `null` means v1 and is wrong).

2. Optional claims (the `email` claim on the id and access tokens):

   ```bash
   az ad app show --id <client-id> --query "optionalClaims"
   ```

3. Requested API permissions:

   ```bash
   az ad app show --id <client-id> --query "requiredResourceAccess"
   az ad app permission list --id <client-id>
   ```

4. Consent state: the tenant-wide grants for the app's service principal (look for
   `consentType: AllPrincipals` and scope containing `openid offline_access`):

   ```bash
   az rest --method GET --url "https://graph.microsoft.com/v1.0/servicePrincipals?\$filter=appId eq '<client-id>'&\$select=id,appId,displayName"
   az rest --method GET --url "https://graph.microsoft.com/v1.0/oauth2PermissionGrants?\$filter=clientId eq '<service-principal-object-id-from-previous-command>'"
   ```

5. App roles (superadmin registration only; expect the three `Platform.*` values, enabled):

   ```bash
   az ad app show --id <superadmin-client-id> --query "appRoles[].{value:value, displayName:displayName, allowedMemberTypes:allowedMemberTypes, isEnabled:isEnabled}"
   ```

6. Who holds a role (role assignments on the service principal; GET only):

   ```bash
   az rest --method GET --url "https://graph.microsoft.com/v1.0/servicePrincipals/<service-principal-object-id>/appRoleAssignedTo"
   ```
