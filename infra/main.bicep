// Restaurant-ordering-system — one environment's Azure resources.
//
// Reproduces what was created by hand for dev on 2026-09-23, so a second
// environment is one command rather than an afternoon in the portal:
//
//   az group create -n rg-restaurant-ordering-system-test -l westeurope
//   az deployment group create -g rg-restaurant-ordering-system-test \
//     -f infra/main.bicep -p env=test
//
// Production is the same template with infra/main.prod.bicepparam, which sets
// the names, region and hardening that differ from dev. The database, storage
// account and Function App each have their own name parameter, so none of them
// is forced to follow the `<prefix>-<env>` pattern. See docs/specs.md §20.
//
// Everything sits in the EU because the platform holds diner data as a
// processor for restaurants in Germany, and Australia has no EU adequacy
// decision. Do not move these to an Australian region.
//
// What this file leaves to the owner, deliberately:
//   - Entra app registrations (a tenant-level change, made by hand)
//   - Stripe configuration (not an Azure resource)
//   - secret app settings — they are set after deployment from the vault .env
//   - the GitHub federated credential and its role assignment, UNLESS
//     githubFederatedSubject and/or githubFederatedSubjectImmutable is set:
//     then this file creates the credentials on the deployment identity, and
//     Website Contributor on the Function App once either is set. Both empty
//     (the default) means add them by hand — see README.
//
// Both subject forms exist because this repo presents GitHub's immutable OIDC
// subject (`repo:Owner@ID/Repo@ID:environment:<env>`), while the classic form
// is kept for compatibility. Set the immutable one from
// `gh api repos/<owner>/<repo>/actions/oidc/customization/sub`; prod does.

@description('Environment suffix: dev, test, prod.')
@allowed(['dev', 'test', 'prod'])
param env string

@description('Region for compute and data. Must stay in the EU.')
param location string = 'westeurope'

@description('Function App name. Globally unique (*.azurewebsites.net). Production is "restaurant-ordering-system" because promote.yml deploys to that name.')
@minLength(2)
@maxLength(60)
param functionAppName string = 'restaurant-ordering-system-${env}'

@description('Storage account name: 3-24 chars, lowercase letters and digits only. Globally unique.')
@minLength(3)
@maxLength(24)
param storageAccountName string = 'restaurantordsys${env}'

@description('Cosmos DB account name: 3-44 chars, lowercase letters, digits and hyphens. Globally unique.')
@minLength(3)
@maxLength(44)
param cosmosAccountName string = 'restaurant-ordering-system-db-${env}'

@description('Cosmos database name inside the account. The same in every environment, so the code needs no per-environment change.')
param databaseName string = 'restaurant-ordering-system-db'

@description('Cosmos continuous-backup retention window.')
@allowed(['Continuous7Days', 'Continuous30Days'])
param cosmosBackupTier string = 'Continuous30Days'

@description('Create an explicit Log Analytics workspace and make Application Insights workspace-based. false keeps dev\'s shape (Azure-managed workspace).')
param createLogAnalytics bool = false

@description('Days of soft delete for blobs and containers. 0 = off (dev). Production uses 30.')
@minValue(0)
@maxValue(365)
param blobSoftDeleteDays int = 0

@description('Optional classic federated-credential subject for GitHub Actions, e.g. "repo:Fair-Technology/restaurant-ordering-system-backend:environment:production". Empty = create none (add it by hand, see README).')
param githubFederatedSubject string = ''

@description('Optional IMMUTABLE federated-credential subject, e.g. "repo:Fair-Technology@175465322/restaurant-ordering-system-backend@1050545921:environment:production". This repo presents the immutable form, so without it a deploy pipeline cannot log in. Empty = create none.')
param githubFederatedSubjectImmutable string = ''

@description('Customer-managed domain name for production email (e.g. mail.example.com). Empty = no domain named yet; prod stays on EMAIL_TRANSPORT=log. Dev always uses the free Azure-managed domain regardless of this parameter.')
param prodEmailDomainName string = ''

@description('Switch prod email sending on. Only set true once prodEmailDomainName has passed DNS verification (ownership TXT, SPF, DKIM) end to end — see infra/README.md. Until then this stays false and prod stays on EMAIL_TRANSPORT=log even though the domain/communication-service resources already exist.')
param enableAcsEmail bool = false

@description('Static Web Apps plan. Free is capped per subscription/region (the 2026-12-04 production deploy was refused for admin and superadmin: "maximum number of static sites with Free sku ... is 10") and has no SLA; production uses Standard.')
@allowed(['Free', 'Standard'])
param staticWebAppSku string = 'Free'

@description('Region for Static Web Apps — a shorter list than other services.')
@allowed(['westeurope', 'eastasia', 'centralus', 'eastus2', 'westus2'])
param staticWebAppLocation string = 'westeurope'

var prefix = 'restaurant-ordering-system'
var storageName = storageAccountName
var cosmosName = cosmosAccountName

// Containers and their partition keys. Products and categories partition by
// shop so one restaurant's menu reads as a single partition; everything else
// is keyed by its own id. Staff accounts partition by shop too, so one
// restaurant's staff reads as a single partition, with a unique key on
// username scoped to that partition.
var containers = [
  { name: 'shops', pk: '/id', uniqueKeys: [] }
  { name: 'products', pk: '/shopId', uniqueKeys: [] }
  { name: 'categories', pk: '/shopId', uniqueKeys: [] }
  { name: 'option_groups', pk: '/shopId', uniqueKeys: [] }
  { name: 'orders', pk: '/id', uniqueKeys: [] }
  { name: 'checkout_sessions', pk: '/id', uniqueKeys: [] }
  // Cosmos needs a composite index for any multi-property ORDER BY; this backs findUsers()'s `ORDER BY c.email ASC, c.id ASC`.
  { name: 'users', pk: '/id', uniqueKeys: [], compositeIndexes: [ [ { path: '/email', order: 'ascending' }, { path: '/id', order: 'ascending' } ] ] }
  { name: 'plans', pk: '/id', uniqueKeys: [] }
  { name: 'plan_pricing', pk: '/id', uniqueKeys: [] }
  { name: 'shop_subscriptions', pk: '/id', uniqueKeys: [] }
  { name: 'shop_usage', pk: '/id', uniqueKeys: [] }
  // Partitioned by /shopId so the Activity page's per-shop count/page/DISTINCT-actor queries hit one
  // partition instead of fanning out across every restaurant. Replaces the old `auditLogs` container
  // (/id partition key, can't be changed in place) — that container is intentionally left out of this
  // array so an incremental deployment does not delete it; see docs/specs.md "Audit log" for the
  // manual cleanup step. Platform-level entries use shopId 'platform', same as before.
  { name: 'audit_logs_v2', pk: '/shopId', uniqueKeys: [] }
  { name: 'push_subscriptions', pk: '/id', uniqueKeys: [] }
  { name: 'system_config', pk: '/id', uniqueKeys: [] }
  { name: 'staff_accounts', pk: '/shopId', uniqueKeys: [ '/username' ] }
  { name: 'invoices', pk: '/shopId', uniqueKeys: [ '/number' ] }
  { name: 'content_reports', pk: '/id', uniqueKeys: [] }
]

// Dev's AzureManagedDomain self-verifies instantly, so dev gets a domain unconditionally.
// Prod only gets a domain resource once the owner has actually named one.
var createEmailDomain = env == 'dev' || !empty(prodEmailDomainName)
var emailDomainResourceName = env == 'dev' ? 'AzureManagedDomain' : prodEmailDomainName
// acs is only ever selected for prod once enableAcsEmail is explicitly flipped true AND a
// domain name exists; dev needs no such gate because AzureManagedDomain is pre-verified.
var emailTransport = env == 'dev' ? 'acs' : ((enableAcsEmail && !empty(prodEmailDomainName)) ? 'acs' : 'log')
var emailSenderAddress = createEmailDomain ? 'DoNotReply@${emailDomain.properties.mailFromSenderDomain}' : ''
var staticApps = ['storefront', 'admin', 'superadmin']

// ── Data ──────────────────────────────────────────────────────────────────────

// Order emails (received, accepted, ready, declined, cancelled, "order waiting" alert) and
// invoice PDFs go through this. Data location is EU-only like everything else (see header).
resource emailService 'Microsoft.Communication/emailServices@2023-04-01' = {
  name: '${prefix}-email-${env}'
  location: 'global'
  properties: { dataLocation: 'Europe' }
}

// Dev: Azure-managed sub-domain, auto-verified, free, rate-limited (see README). Prod: our own
// domain, created only once the owner has named one (prodEmailDomainName), and still requires
// manual DNS verification afterwards — see README "Order emails and timer".
resource emailDomain 'Microsoft.Communication/emailServices/domains@2023-04-01' = if (createEmailDomain) {
  parent: emailService
  name: emailDomainResourceName
  location: 'global'
  properties: {
    domainManagement: env == 'dev' ? 'AzureManaged' : 'CustomerManaged'
  }
}

resource emailCommService 'Microsoft.Communication/communicationServices@2023-04-01' = {
  name: '${prefix}-acs-${env}'
  location: 'global'
  properties: {
    dataLocation: 'Europe'
    linkedDomains: createEmailDomain ? [ emailDomain.id ] : []
  }
}

// Serverless: this bills per request rather than per provisioned throughput,
// which is the right shape for an environment that is idle most of the day.
resource cosmos 'Microsoft.DocumentDB/databaseAccounts@2024-11-15' = {
  name: cosmosName
  location: location
  kind: 'GlobalDocumentDB'
  properties: {
    databaseAccountOfferType: 'Standard'
    consistencyPolicy: { defaultConsistencyLevel: 'Session' }
    locations: [ { locationName: location, failoverPriority: 0, isZoneRedundant: false } ]
    capabilities: [ { name: 'EnableServerless' } ]
    // 30-day point-in-time restore. Reaches back 30 days only; the eight-year copy of orders and
    // invoices is the archive container below (scripts/backup, docs/specs.md §20, "Backups").
    backupPolicy: { type: 'Continuous', continuousModeProperties: { tier: cosmosBackupTier } }
    minimalTlsVersion: 'Tls12'
  }
}

resource database 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases@2024-11-15' = {
  parent: cosmos
  name: databaseName
  properties: { resource: { id: databaseName } }
}

// Production hardening (docs/specs.md §20): blocks `az cosmosdb delete` and portal delete on
// the account. Scoped to the Cosmos account only, not the resource group, so other prod
// resources stay deletable if ever needed. This is deliberately NOT removable by a template
// re-run with a different env value — only env=='prod' ever creates it, and removing it when
// env stays 'prod' requires deleting this resource from the template, which is a reviewable
// code change. To actually delete the account later (e.g. decommissioning), a human must first
// run `az lock delete` by hand — see infra/README.md.
resource cosmosDeleteLock 'Microsoft.Authorization/locks@2020-05-01' = if (env == 'prod') {
  name: 'cosmos-delete-lock'
  scope: cosmos
  properties: {
    level: 'CanNotDelete'
    notes: 'Production Cosmos account (docs/specs.md §20). Remove deliberately with az lock delete before any intended deletion of the account — see infra/README.md.'
  }
}

resource cosmosContainers 'Microsoft.DocumentDB/databaseAccounts/sqlDatabases/containers@2024-11-15' = [for c in containers: {
  parent: database
  name: c.name
  properties: {
    // Optional properties are composed in with union() so they are only PRESENT when they have a
    // real value. A property set to Bicep's null literal passes build/lint/what-if but ARM rejects
    // it at deploy time (BadRequest "One of the specified inputs is invalid").
    resource: union(
      {
        id: c.name
        partitionKey: { paths: [ c.pk ], kind: 'Hash' }
      },
      empty(c.uniqueKeys) ? {} : { uniqueKeyPolicy: { uniqueKeys: [ { paths: c.uniqueKeys } ] } },
      // Only containers that declare composite indexes get an explicit policy (today's defaults plus
      // the composites); every other container keeps Cosmos's default indexing untouched.
      empty(c.?compositeIndexes ?? []) ? {} : {
        indexingPolicy: {
          indexingMode: 'consistent'
          automatic: true
          includedPaths: [ { path: '/*' } ]
          excludedPaths: [ { path: '/"_etag"/?' } ]
          compositeIndexes: c.compositeIndexes
        }
      },
      // -1 = each item's own ttl applies (checkout sessions set 3600); nothing expires without one
      c.name == 'checkout_sessions' ? { defaultTtl: -1 } : {}
    )
  }
}]

// Holds menu and dish images, and the Functions deployment package.
resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: storageName
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    supportsHttpsTrafficOnly: true
    // Shop logos, cover images and dish photos are shown to diners straight from
    // storage, so public reads must be possible. Only the product-media container
    // turns them on; every other container stays private.
    allowBlobPublicAccess: true
  }
}

// The admin uploads images straight from the browser to storage with a
// short-lived upload link, so storage must accept cross-site requests from the
// front-ends or the browser blocks the upload.
resource blobService 'Microsoft.Storage/storageAccounts/blobServices@2023-05-01' = {
  parent: storage
  name: 'default'
  properties: {
    deleteRetentionPolicy: { enabled: blobSoftDeleteDays > 0, days: max(blobSoftDeleteDays, 1) }
    containerDeleteRetentionPolicy: { enabled: blobSoftDeleteDays > 0, days: max(blobSoftDeleteDays, 1) }
    cors: {
      corsRules: concat([
        {
          allowedOrigins: [
            'https://${staticSites[indexOf(staticApps, 'storefront')].properties.defaultHostname}'
            'https://${staticSites[indexOf(staticApps, 'admin')].properties.defaultHostname}'
            'https://${staticSites[indexOf(staticApps, 'superadmin')].properties.defaultHostname}'
          ]
          allowedMethods: [ 'GET', 'HEAD', 'PUT', 'OPTIONS' ]
          allowedHeaders: [ '*' ]
          exposedHeaders: [ '*' ]
          maxAgeInSeconds: 3600
        }
      ], env == 'dev' ? [
        // Local admin (port 5174) and superadmin (port 5175) dev uploads via SAS straight to blob storage. Dev only, never prod/test.
        // This rule already exists in the live dev account (added by hand); this brings the template back in sync with it.
        {
          allowedOrigins: [ 'http://localhost:5174', 'http://localhost:5175' ]
          allowedMethods: [ 'GET', 'HEAD', 'PUT', 'OPTIONS' ]
          allowedHeaders: [ '*' ]
          exposedHeaders: [ '*' ]
          maxAgeInSeconds: 3600
        }
      ] : [])
    }
  }
}

// Long-term archive of the `orders` and `invoices` containers (JSONL + manifest, written by
// scripts/backup/export.ts). Private. Restaurants must keep these records eight years (2922 days).
// The retention policy is created UNLOCKED: locking is irreversible, so a human locks it
// (az storage container immutability-policy lock) after confirming the period with the tax adviser.
resource archiveContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'records-archive'
  properties: { publicAccess: 'None' }
}

resource archiveRetention 'Microsoft.Storage/storageAccounts/blobServices/containers/immutabilityPolicies@2023-05-01' = {
  parent: archiveContainer
  name: 'default'
  properties: {
    immutabilityPeriodSinceCreationInDays: 2922
    allowProtectedAppendWrites: false
  }
}

resource deploymentContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  name: '${storageName}/default/app-package'
  dependsOn: [ storage ]
}

// Shop and dish images. 'Blob' lets anyone read a file by its exact address,
// but not list the container's contents.
resource mediaContainer 'Microsoft.Storage/storageAccounts/blobServices/containers@2023-05-01' = {
  parent: blobService
  name: 'product-media'
  properties: {
    publicAccess: 'Blob'
  }
}

// ── Identity and telemetry ────────────────────────────────────────────────────

// Used by GitHub Actions to deploy without a stored password. Its federated
// credential — which names the repo and branch allowed to use it — is added
// after deployment, because it changes whenever a repo is renamed.
resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-id-${env}'
  location: location
}

resource logWorkspace 'Microsoft.OperationalInsights/workspaces@2023-09-01' = if (createLogAnalytics) {
  name: 'log-${prefix}-${env}'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource insights 'Microsoft.Insights/components@2020-02-02' = {
  name: '${prefix}-${env}'
  location: location
  kind: 'web'
  properties: {
    Application_Type: 'web'
    WorkspaceResourceId: createLogAnalytics ? logWorkspace.id : null
  }
}

// ── Compute ───────────────────────────────────────────────────────────────────

// Flex Consumption: scales to zero when nobody is ordering, which is most of
// the time in a non-production environment.
resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: 'asp-${prefix}-${env}'
  location: location
  sku: { name: 'FC1', tier: 'FlexConsumption' }
  kind: 'functionapp'
  properties: { reserved: true }
}

resource functionApp 'Microsoft.Web/sites@2023-12-01' = {
  name: functionAppName
  location: location
  kind: 'functionapp,linux'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: { '${identity.id}': {} }
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    functionAppConfig: {
      runtime: { name: 'node', version: '22' }
      scaleAndConcurrency: { instanceMemoryMB: 2048, maximumInstanceCount: 40 }
      deployment: {
        storage: {
          type: 'blobContainer'
          value: '${storage.properties.primaryEndpoints.blob}app-package'
          authentication: {
            type: 'UserAssignedIdentity'
            userAssignedIdentityResourceId: identity.id
          }
        }
      }
    }
    siteConfig: {
      // The three front-ends call the API from the browser, so their origins
      // must be allowed here or every request is blocked.
      cors: {
        allowedOrigins: [for (app, i) in staticApps: 'https://${staticSites[i].properties.defaultHostname}']
      }
      appSettings: [
        { name: 'APPLICATIONINSIGHTS_CONNECTION_STRING', value: insights.properties.ConnectionString }
        { name: 'COSMOS_DB_ENDPOINT', value: cosmos.properties.documentEndpoint }
        { name: 'COSMOS_DB_DATABASE_ID', value: databaseName }
        { name: 'COSMOS_SHOP_CONTAINER', value: 'shops' }
        { name: 'COSMOS_PRODUCT_CONTAINER', value: 'products' }
        { name: 'COSMOS_CATEGORY_CONTAINER', value: 'categories' }
        { name: 'COSMOS_OPTION_GROUP_CONTAINER', value: 'option_groups' }
        { name: 'COSMOS_USERS_CONTAINER', value: 'users' }
        { name: 'COSMOS_PLANS_CONTAINER', value: 'plans' }
        { name: 'COSMOS_PLAN_PRICING_CONTAINER', value: 'plan_pricing' }
        { name: 'COSMOS_SUBSCRIPTIONS_CONTAINER', value: 'shop_subscriptions' }
        { name: 'COSMOS_USAGE_CONTAINER', value: 'shop_usage' }
        { name: 'COSMOS_CHECKOUT_SESSION_CONTAINER', value: 'checkout_sessions' }
        { name: 'COSMOS_PUSH_SUBSCRIPTIONS_CONTAINER', value: 'push_subscriptions' }
        { name: 'EMAIL_TRANSPORT', value: emailTransport }
        { name: 'ACS_EMAIL_SENDER', value: emailSenderAddress }
        { name: 'ACS_EMAIL_CONNECTION_STRING', value: emailCommService.listKeys().primaryConnectionString }
        { name: 'STORAGE_ACCOUNT_NAME', value: storageName }
        // Host state (timer leases) over the identity, so no storage key sits in the template.
        { name: 'AzureWebJobsStorage__accountName', value: storageName }
        { name: 'AzureWebJobsStorage__credential', value: 'managedidentity' }
        { name: 'AzureWebJobsStorage__clientId', value: identity.properties.clientId }
        // Where Stripe sends the owner back after subscription checkout.
        { name: 'ADMIN_APP_URL', value: 'https://${staticSites[indexOf(staticApps, 'admin')].properties.defaultHostname}' }
        { name: 'STOREFRONT_BASE_URL', value: 'https://${staticSites[indexOf(staticApps, 'storefront')].properties.defaultHostname}' }
        // Injected-clock routes (e.g. the 90-day wind-down "as of" a date) exist only in dev.
        // Fail-closed: anything but the exact string 'true' leaves them unregistered (404).
        { name: 'ENABLE_TEST_CLOCK_ROUTES', value: env == 'dev' ? 'true' : 'false' }
        // Delivery-address retention window in days (SPECS section 15). 180 is PROVISIONAL pending
        // owner confirmation; a setting so the confirmed figure needs no code change (the job
        // defaults to 180 when this is unset).
        { name: 'DELIVERY_ADDRESS_RETENTION_DAYS', value: '180' }
        // Hide the default Functions welcome page at the root URL (it disclosed the platform / Kestrel fingerprint publicly).
        { name: 'AzureWebJobsDisableHomepage', value: 'true' }
        // Secrets — COSMOS_DB_KEY, STORAGE_ACCOUNT_KEY, ENTRA_*, STRIPE_*, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto:) — are
        // set after deployment from the vault .env, never committed here.
      ]
    }
  }
}

// The identity reads the deployment package and holds the host's timer leases.
// This same assignment is what lets the archiveTimer function write to records-archive.
var storageBlobDataOwner = 'b7e6dc6d-f1e8-4753-8033-0f276bb0955b'
resource identityStorageAccess 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(storage.id, identity.id, storageBlobDataOwner)
  scope: storage
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', storageBlobDataOwner)
  }
}

// Cosmos data-plane READ for the identity, so the daily archiveTimer can export orders + invoices
// without a key. Built-in Data Reader, scoped to the app database only.
var cosmosDataReader = '00000000-0000-0000-0000-000000000001'
resource identityCosmosRead 'Microsoft.DocumentDB/databaseAccounts/sqlRoleAssignments@2024-11-15' = {
  parent: cosmos
  name: guid(cosmos.id, identity.id, cosmosDataReader)
  properties: {
    roleDefinitionId: resourceId('Microsoft.DocumentDB/databaseAccounts/sqlRoleDefinitions', cosmosName, cosmosDataReader)
    principalId: identity.properties.principalId
    scope: '${cosmos.id}/dbs/${databaseName}'
  }
}

// GitHub Actions deploy credential — only when a subject is supplied.
// Two resources, because GitHub's immutable-subject rollout means the token
// carries `repo:Owner@ID/Repo@ID:...` on this repo while the classic form may
// still be what an older workflow presents. Dev's identity registers both.
resource githubCredential 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = if (!empty(githubFederatedSubject)) {
  parent: identity
  name: 'github-${env}'
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: githubFederatedSubject
    audiences: [ 'api://AzureADTokenExchange' ]
  }
}

resource githubCredentialImmutable 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = if (!empty(githubFederatedSubjectImmutable)) {
  parent: identity
  name: 'github-${env}-immutable'
  // Two writes under one managed identity must not run in parallel
  // (ConcurrentFederatedIdentityCredentialsWritesForSingleManagedIdentity).
  dependsOn: [ githubCredential ]
  properties: {
    issuer: 'https://token.actions.githubusercontent.com'
    subject: githubFederatedSubjectImmutable
    audiences: [ 'api://AzureADTokenExchange' ]
  }
}

var websiteContributor = 'de139f84-1756-47ae-9be6-808fbbe84772'
resource deployRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = if (!empty(githubFederatedSubject) || !empty(githubFederatedSubjectImmutable)) {
  name: guid(functionApp.id, identity.id, websiteContributor)
  scope: functionApp
  properties: {
    principalId: identity.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: subscriptionResourceId('Microsoft.Authorization/roleDefinitions', websiteContributor)
  }
}

// ── Front-ends ────────────────────────────────────────────────────────────────

resource staticSites 'Microsoft.Web/staticSites@2023-12-01' = [for app in staticApps: {
  name: '${prefix}-${app}-${env}'
  location: staticWebAppLocation
  sku: { name: staticWebAppSku, tier: staticWebAppSku }
  properties: {}
}]

// ── Outputs ───────────────────────────────────────────────────────────────────

output functionAppName string = functionApp.name
output functionAppHostname string = functionApp.properties.defaultHostName
output cosmosAccountName string = cosmos.name
output logAnalyticsWorkspace string = createLogAnalytics ? logWorkspace.name : ''
output cosmosEndpoint string = cosmos.properties.documentEndpoint
output storageAccountName string = storageName
output identityClientId string = identity.properties.clientId
output identityPrincipalId string = identity.properties.principalId
output staticWebAppNames array = [for (app, i) in staticApps: staticSites[i].name]
output communicationServiceName string = emailCommService.name
output emailDomainName string = createEmailDomain ? emailDomain.name : ''
