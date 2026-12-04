#!/usr/bin/env python3
"""Production customer (External ID) sign-in inside tenant speiselandprod, mirroring dev
(read back read-only 2026-12-04): API app (scope api.access, v2, email on ACCESS token),
browser app (SPA redirect, v2, email on ID token), tenant-wide consent, sign-up flow.
Prints/saves only public ids. Never prints the Graph token."""
import json, subprocess, sys, time, urllib.request, urllib.error, urllib.parse

T = "f11bcb39-27b2-467f-a7a4-f6e649643e61"
TENANT_NAME = "speiselandprod"
ADMIN_URL = "https://gentle-stone-0d22de303.3.azurestaticapps.net"
API_NAME = "Speiseland Owner API (prod)"
SPA_NAME = "Speiseland Admin (prod)"
FLOW_NAME = "speiseland-susi"
OUT = None
GRAPH_APP = "00000003-0000-0000-c000-000000000000"
OPENID, OFFLINE = "37f7f235-527c-4136-accd-4a02d197296e", "7427e0e9-2fba-42fe-b0c0-848c9e6a8182"

TOKEN = subprocess.check_output(["az", "account", "get-access-token", "--tenant", T, "--resource",
                                 "https://graph.microsoft.com", "--query", "accessToken", "-o", "tsv"]).decode().strip()


def call(method, path, body=None, retries=10):
    url = "https://graph.microsoft.com/v1.0" + path
    data = json.dumps(body).encode() if body is not None else None
    for i in range(retries):
        req = urllib.request.Request(url, data=data, method=method,
                                     headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req) as r:
                txt = r.read().decode()
                return json.loads(txt) if txt else {}
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:600]
            if e.code in (404, 429, 500, 502, 503) and i < retries - 1:
                time.sleep(6)
                continue
            print(f"HTTP {e.code} {method} {path}: {msg}", file=sys.stderr)
            raise


# no duplicates
for n in (API_NAME, SPA_NAME):
    r = call("GET", "/applications?" + urllib.parse.urlencode(
        {"$filter": "displayName eq '%s'" % n.replace("'", "''"), "$select": "id"}, quote_via=urllib.parse.quote))
    if r.get("value"):
        sys.exit(f"app '{n}' already exists, abort (no duplicates)")

# 1. API app
api = call("POST", "/applications", {"displayName": API_NAME, "signInAudience": "AzureADMyOrg"})
API_OBJ, API_ID = api["id"], api["appId"]
SCOPE_ID = subprocess.check_output(["python3", "-c", "import uuid;print(uuid.uuid4())"]).decode().strip()
call("PATCH", f"/applications/{API_OBJ}", {
    "identifierUris": [f"api://{API_ID}"],
    "api": {"requestedAccessTokenVersion": 2, "oauth2PermissionScopes": [{
        "id": SCOPE_ID, "type": "User", "value": "api.access", "isEnabled": True,
        "adminConsentDisplayName": "Access the ordering API",
        "adminConsentDescription": "Allows the signed-in user's app to call the ordering API on their behalf.",
        "userConsentDisplayName": "Access the ordering API",
        "userConsentDescription": "Allows the app to call the ordering API as you."}]},
    "optionalClaims": {"accessToken": [{"name": "email", "essential": False, "additionalProperties": []}]},
})

# 2. Browser (SPA) app
spa = call("POST", "/applications", {"displayName": SPA_NAME, "signInAudience": "AzureADMyOrg"})
SPA_OBJ, SPA_ID = spa["id"], spa["appId"]
call("PATCH", f"/applications/{SPA_OBJ}", {
    "spa": {"redirectUris": [ADMIN_URL]},
    "api": {"requestedAccessTokenVersion": 2},
    "optionalClaims": {"idToken": [{"name": "email", "essential": False, "additionalProperties": []}]},
    "requiredResourceAccess": [
        {"resourceAppId": GRAPH_APP, "resourceAccess": [{"id": OPENID, "type": "Scope"}, {"id": OFFLINE, "type": "Scope"}]},
        {"resourceAppId": API_ID, "resourceAccess": [{"id": SCOPE_ID, "type": "Scope"}]}],
})

# 3. Enterprise applications
api_sp = call("POST", "/servicePrincipals", {"appId": API_ID})["id"]
spa_sp = call("POST", "/servicePrincipals", {"appId": SPA_ID})["id"]
graph_sp = call("GET", f"/servicePrincipals(appId='{GRAPH_APP}')?$select=id")["id"]
time.sleep(6)

# 4. Tenant-wide consent, same as dev (AllPrincipals)
call("POST", "/oauth2PermissionGrants", {"clientId": spa_sp, "consentType": "AllPrincipals",
                                         "resourceId": graph_sp, "scope": "openid offline_access"})
call("POST", "/oauth2PermissionGrants", {"clientId": spa_sp, "consentType": "AllPrincipals",
                                         "resourceId": api_sp, "scope": "api.access"})

# 5. Sign-up / sign-in flow, same shape as dev's `restaurant-ordering-susi`
flow = call("POST", "/identity/authenticationEventsFlows", {
    "@odata.type": "#microsoft.graph.externalUsersSelfServiceSignUpEventsFlow",
    "displayName": FLOW_NAME,
    "conditions": {"applications": {"includeApplications": [{"appId": SPA_ID}]}},
    "onInteractiveAuthFlowStart": {
        "@odata.type": "#microsoft.graph.onInteractiveAuthFlowStartExternalUsersSelfServiceSignUp",
        "isSignUpAllowed": True},
    "onAuthenticationMethodLoadStart": {
        "@odata.type": "#microsoft.graph.onAuthenticationMethodLoadStartExternalUsersSelfServiceSignUp",
        "identityProviders": [{"@odata.type": "#microsoft.graph.builtInIdentityProvider", "id": "EmailPassword-OAUTH"}]},
    "onAttributeCollection": {
        "@odata.type": "#microsoft.graph.onAttributeCollectionExternalUsersSelfServiceSignUp",
        "attributes": [{"id": "email"}, {"id": "displayName"}],
        "attributeCollectionPage": {"views": [{"inputs": [
            {"attribute": "email", "label": "Email", "inputType": "text", "hidden": True, "editable": False,
             "writeToDirectory": True, "required": True, "validationRegEx": "^.*", "options": []},
            {"attribute": "displayName", "label": "Your name", "inputType": "text", "hidden": False, "editable": True,
             "writeToDirectory": True, "required": True, "validationRegEx": "^.*", "options": []}]}]}},
    "onUserCreateStart": {
        "@odata.type": "#microsoft.graph.onUserCreateStartExternalUsersSelfServiceSignUp",
        "userTypeToCreate": "member"},
})

lines = [
    f"ENTRA_TENANT_ID={T}",
    f"ENTRA_TENANT_NAME={TENANT_NAME}",
    f"ENTRA_CLIENT_ID={API_ID}",
    f"ADMIN_BROWSER_CLIENT_ID={SPA_ID}",
    f"ADMIN_API_SCOPE=api://{API_ID}/api.access",
    f"USER_FLOW_ID={flow.get('id')}",
]
pass
print("\n".join(lines))
