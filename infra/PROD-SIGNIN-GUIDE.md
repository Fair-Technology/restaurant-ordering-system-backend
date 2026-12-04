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
> Pick it at creation time and double check before you press Create.

Decision already made (2026-12-02): production gets its **own** customer tenant, separate from dev,
EU data location, product name "Speiseland" (from specs.md §20, unverified against code).

1. Follow Microsoft's guide to create an External ID tenant for customers:
   https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-create-external-id-tenant
   (Microsoft Learn: that URL)
2. Name the tenant after the product and environment. Suggestions: `speiselandprod` or
   `speiseland-prod`. The exact string is your call. The `.onmicrosoft.com` name must be
   unique across all of Microsoft Entra, so if it is rejected, just try another suffix.
   (Dev is `restaurantorderingdev.onmicrosoft.com`, from specs.md §20.)
3. Set the data location to **Europe**.
4. **Immediately write down two values somewhere safe**, you will need them repeatedly below:
   - the new **tenant ID** (a GUID) → becomes `ENTRA_TENANT_ID`
   - the **`.onmicrosoft.com` name** (just the part before `.onmicrosoft.com` is what the code
     wants) → becomes `ENTRA_TENANT_NAME`

   The backend uses the tenant ID as the issuer subdomain and the tenant name for the key-fetch
   URL (verified against code: `src/infrastructure/auth/trustedIssuers.ts` lines 27 to 38).

---

## B. App registration for the production customer sign-in (admin app)

**Only one app registration is needed.** It is both the single-page app (rs-admin) and the API the
backend validates tokens for. The SPA's own client id *is* the token audience, so the backend's
`ENTRA_CLIENT_ID` must equal rs-admin's `VITE_MSAL_CLIENT_ID` (verified against code:
`trustedIssuers.ts` line 29 and 36; rs-admin `src/config/msalConfig.ts` line 13 and
`apiRequest` line 31 to 33). The storefront needs none (see top).

### Timing: do this after the first production deploy (recommended)

Static Web App addresses are random names Azure assigns when the resource is created
(for example `black-beach-003798903.6.azurestaticapps.net` in dev), so **you cannot know the redirect
URI until the production infra is deployed**.

- **Option (a), recommended:** deploy the production infra first (`infra/PROD-RUNBOOK.md`), read the
  rs-admin Static Web App's real hostname, then create this app registration with the right
  redirect URI from the start. No throwaway placeholder.
- **Option (b), possible:** create the registration now with a placeholder redirect URI and edit it
  after the deploy. Works, but you touch the registration twice and a stale placeholder is easy
  to forget.

This guide assumes (a). When custom domains are added later, the list in `infra/PROD-RUNBOOK.md` §13
already says to add that redirect URI again; this guide only covers the first (default hostname) one.

### Steps (in the new production customer tenant)

1. Register a new application: Entra admin centre → App registrations → New registration. Name it
   e.g. `Speiseland Admin (prod)`. (Microsoft Learn:
   https://learn.microsoft.com/en-us/entra/identity-platform/quickstart-register-app)
2. Platform type **Single-page application (SPA)**, redirect URI `https://<rs-admin-prod-hostname>`
   (the origin only, no path). The app signs in with `redirectUri: window.location.origin`
   (verified against code: rs-admin `src/config/msalConfig.ts` line 15), so the registered URI must
   be exactly the site's origin.
3. Write down the **Application (client) ID** → becomes backend `ENTRA_CLIENT_ID` and rs-admin
   `VITE_MSAL_CLIENT_ID`.
4. **Expose an API**: set the Application ID URI to `api://<this-app's-own-client-id>`, then add one
   scope. I could not find dev's scope name in the repo (the value lives only in the dev GitHub
   environment variable), so match whatever dev uses (see Appendix F, `api.oauth2PermissionScopes`).
   If you have no preference, `access_as_admin` is the convention used in the sibling copyshop-system
   codebase (convention seen elsewhere, not required by this repo's code). The full scope string,
   `api://<client-id>/<scope-name>`, → rs-admin `VITE_MSAL_API_SCOPE` (rs-admin sends it as
   `apiRequest.scopes`, verified against code: `msalConfig.ts` line 32).
5. **Access token version must be v2.** In the app's Manifest set
   `accessTokenAcceptedVersion` to `2` (in the newer manifest format it sits under `api`).
   (Microsoft Learn:
   https://learn.microsoft.com/en-us/entra/identity-platform/reference-app-manifest)
   Why it matters: the backend only trusts issuer URLs ending `/v2.0`; a v1.0 token (issuer
   `sts.windows.net`) would be refused (verified against code: `trustedIssuers.ts` lines 34 and 45,
   no v1.0 issuer exists).
6. **Optional claim `email`**: Token configuration → Add optional claim → add `email` to the **ID**
   token and the **Access** token (accept the prompt to add the Graph `email` permission if
   offered). Entra does not put the email on the token otherwise, and requesting the scope does
   nothing. The spec's own words: "copyshop lost a debugging session to it" (specs.md §20 / the
   sign-in section; from specs.md only, unverified against code). Self-service sign-ups store their
   address where it is not a claim source, so do this now, not after the first sign-up fails.
7. **API permissions**: add Microsoft Graph → Delegated → `openid` and `offline_access`
   (the app requests `openid`, `profile`, `offline_access`, verified against code: rs-admin
   `msalConfig.ts` line 28).
8. **Grant tenant-wide admin consent**, required, and repeated for prod (specs.md §20, dev done
   2026-11-28; from specs.md only). Portal: API permissions → "Grant admin consent for <tenant>".
   CLI equivalent: `az ad app permission admin-consent --id <appId>`. **That is a write**, so you
   run it yourself; nothing in this ticket or Claude runs it.
9. **Sign-up user flow**: External ID → User flows → create a sign-up/sign-in flow and attach this
   app. **Unverified:** I could not find the dev user flow's exact attribute list in `specs.md` or
   the repo. Before building the prod one, open the dev tenant's flow (External ID → User flows),
   screenshot it, and match the collected attributes exactly.
10. Record the values (names only here; real values go in the vault, never in tickets/chat):
    `ENTRA_TENANT_ID`, `ENTRA_TENANT_NAME`, `ENTRA_CLIENT_ID` (backend app settings) and
    `VITE_MSAL_TENANT_ID`, `VITE_MSAL_TENANT_NAME`, `VITE_MSAL_CLIENT_ID`, `VITE_MSAL_API_SCOPE`
    (rs-admin `production` GitHub environment). All four are required by rs-admin at runtime
    (verified against code: rs-admin `src/config/runtimeConfig.ts` lines 20 to 23).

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
| Production customer (CIAM) tenant ID | A.4 | `ENTRA_TENANT_ID` | rs-admin: `VITE_MSAL_TENANT_ID` | none |
| Production customer (CIAM) tenant name | A.4 | `ENTRA_TENANT_NAME` | rs-admin: `VITE_MSAL_TENANT_NAME` | none |
| Admin app client ID | B.3 | `ENTRA_CLIENT_ID` | rs-admin: `VITE_MSAL_CLIENT_ID` | none |
| Admin app exposed API scope URI (`api://<client-id>/<scope>`) | B.4 | none (backend checks the audience, i.e. the client id, not the scope) | rs-admin: `VITE_MSAL_API_SCOPE` | none |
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
   - `aud` equals the expected client id (admin: `ENTRA_CLIENT_ID`; superadmin:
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
   granted, or was granted on the wrong app registration. Go back to B.8.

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
