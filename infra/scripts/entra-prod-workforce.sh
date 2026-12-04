#!/bin/zsh
# Creates the PRODUCTION superadmin sign-in in the existing workforce tenant, mirroring dev
# (read back read-only on 2026-12-04): an API app (scope + roles) and a browser (SPA) app.
# Prints and saves only public ids. No secret is created or printed.
set -euo pipefail

TENANT=8d4c1fdb-6961-456c-8e29-96e7d93f62c1
SPA_URL=https://jolly-rock-0a2412903.5.azurestaticapps.net
API_NAME="Speiseland API (prod)"
SPA_NAME="Speiseland Superadmin (prod)"
SCR=$(mktemp -d)
GRAPH=https://graph.microsoft.com/v1.0

[ "$(az account show --query tenantId -o tsv)" = "$TENANT" ] || { echo "wrong tenant, abort"; exit 1; }
for n in "$API_NAME" "$SPA_NAME"; do
  c=$(az ad app list --display-name "$n" --query 'length(@)' -o tsv)
  [ "$c" = "0" ] || { echo "app '$n' already exists ($c), abort (no duplicates)"; exit 1; }
done

uuid() { python3 -c 'import uuid;print(uuid.uuid4())'; }
patch() { # $1 object id, $2 json file; retries while Graph replicates the new app
  for i in 1 2 3 4 5 6; do
    az rest --method PATCH --url "$GRAPH/applications/$1" --headers Content-Type=application/json --body @"$2" -o none 2>/dev/null && return 0
    sleep 5
  done
  echo "PATCH failed for $1"; return 1
}

# 1. API app
API_ID=$(az ad app create --display-name "$API_NAME" --sign-in-audience AzureADMyOrg --query appId -o tsv)
API_OBJ=$(az ad app show --id "$API_ID" --query id -o tsv)
SCOPE_ID=$(uuid); R_OWNER=$(uuid); R_SUPPORT=$(uuid); R_RO=$(uuid)
python3 - "$API_ID" "$SCOPE_ID" "$R_OWNER" "$R_SUPPORT" "$R_RO" > "$SCR/api-patch.json" <<'PY'
import json,sys
api,scope,o,s,r=sys.argv[1:]
def role(i,v,n,d): return {"id":i,"value":v,"displayName":n,"description":d,"allowedMemberTypes":["User"],"isEnabled":True,"origin":"Application"}
print(json.dumps({
 "identifierUris":[f"api://{api}"],
 "api":{"requestedAccessTokenVersion":2,"oauth2PermissionScopes":[{
   "id":scope,"type":"User","value":"access_as_user","isEnabled":True,
   "adminConsentDisplayName":"Access the ordering API as the signed-in administrator",
   "adminConsentDescription":"Allow the platform console to call the ordering API on behalf of the signed-in administrator",
   "userConsentDisplayName":"Access the ordering API as you",
   "userConsentDescription":"Allow the platform console to call the ordering API on your behalf"}]},
 "appRoles":[
   role(o,"Platform.Owner","Platform Owner","Full platform administration"),
   role(s,"Platform.Support","Platform Support","Operational support actions across shops"),
   role(r,"Platform.ReadOnly","Platform Read Only","Read-only platform access")]}))
PY
patch "$API_OBJ" "$SCR/api-patch.json"

# 2. Browser (SPA) app
SPA_ID=$(az ad app create --display-name "$SPA_NAME" --sign-in-audience AzureADMyOrg --query appId -o tsv)
SPA_OBJ=$(az ad app show --id "$SPA_ID" --query id -o tsv)
python3 - "$SPA_URL" "$API_ID" "$SCOPE_ID" > "$SCR/spa-patch.json" <<'PY'
import json,sys
url,api,scope=sys.argv[1:]
print(json.dumps({"spa":{"redirectUris":[url]},
 "requiredResourceAccess":[{"resourceAppId":api,"resourceAccess":[{"id":scope,"type":"Scope"}]}]}))
PY
patch "$SPA_OBJ" "$SCR/spa-patch.json"

# 3. Enterprise applications (service principals)
API_SP=$(az ad sp create --id "$API_ID" --query id -o tsv)
SPA_SP=$(az ad sp create --id "$SPA_ID" --query id -o tsv)
GRAPH_SP=$(az ad sp show --id 00000003-0000-0000-c000-000000000000 --query id -o tsv)
sleep 8

# 4. Tenant-wide consent, same grants dev holds
grant() { # resource sp id, scope string
  python3 - "$SPA_SP" "$1" "$2" > "$SCR/grant.json" <<'PY'
import json,sys
c,r,s=sys.argv[1:]
print(json.dumps({"clientId":c,"consentType":"AllPrincipals","resourceId":r,"scope":s}))
PY
  az rest --method POST --url "$GRAPH/oauth2PermissionGrants" --headers Content-Type=application/json --body @"$SCR/grant.json" -o none
}
grant "$API_SP" "access_as_user"
grant "$GRAPH_SP" "openid profile offline_access"

# 5. Platform.Owner for the signed-in operator, on the API app's enterprise application
ME=$(az ad signed-in-user show --query id -o tsv)
python3 - "$ME" "$API_SP" "$R_OWNER" > "$SCR/assign.json" <<'PY'
import json,sys
m,sp,r=sys.argv[1:]
print(json.dumps({"principalId":m,"resourceId":sp,"appRoleId":r}))
PY
az rest --method POST --url "$GRAPH/servicePrincipals/$API_SP/appRoleAssignedTo" --headers Content-Type=application/json --body @"$SCR/assign.json" -o none

rm -f "$SCR/api-patch.json" "$SCR/spa-patch.json" "$SCR/grant.json" "$SCR/assign.json"
{
  echo "WORKFORCE_TENANT_ID=$TENANT"
  echo "WORKFORCE_API_CLIENT_ID=$API_ID"
  echo "SUPERADMIN_BROWSER_CLIENT_ID=$SPA_ID"
  echo "SUPERADMIN_API_SCOPE=api://$API_ID/access_as_user"
  echo "SUPERADMIN_AUTHORITY=https://login.microsoftonline.com/$TENANT"
} 
