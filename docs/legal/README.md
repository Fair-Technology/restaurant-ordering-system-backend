# Legal documents

Everything the platform writes as legal wording lives in code, so a change is one reviewed commit.

| What | Where |
|---|---|
| Data processing agreement (DPA) text, versions | `src/domain/legal/platformDocuments.ts` |
| Sub-processor list (Microsoft services) | `src/domain/legal/platformDocuments.ts` (`SUB_PROCESSORS`) |
| Privacy-notice template shown on each restaurant's storefront | `src/domain/legal/privacyNotice.ts` |
| Impressum rules (what counts as complete) | `src/domain/legal/impressum.ts` |

## Draft status

The DPA's real text (version `2026-11-30`) and the privacy notice (`PRIVACY_TEMPLATE_VERSION = '2026-11-30'`) are published with `isDraft: false` / `PRIVACY_IS_DRAFT = false`. Manish made that call on 2026-11-30, ahead of formal lawyer sign-off, and will confirm the wording with his lawyer afterwards. The two earlier DPA versions (`2026-10-01-draft`, `2026-10-13-draft`) stay in `DPA_VERSIONS` as frozen history, still containing placeholder clauses, for owners who accepted them.

The draft mechanism still exists: `isDraft: true` on a document (or `PRIVACY_IS_DRAFT = true`) makes the admin and storefront show it as a draft. A DPA that leaves draft is a new appended version with `isDraft: false`, which owners accept once; the privacy notice needs no acceptance from diners, so no one is asked again.

## Publishing a new DPA version

1. Append a new `PlatformDocument` to `DPA_VERSIONS`. Never edit a published one: restaurants accepted a specific version, and that record has to stay true.
2. Use a new `version` string (the convention is the publish date, `YYYY-MM-DD`, plus `-draft` while it is a draft).
3. `CURRENT_DPA` is always the last entry.
4. Each version builds from its own frozen `HEADINGS_<date>`/`EXTRA_PARAGRAPHS_<date>` constants; copy-and-override for the new one, never edit an older version's constants.

What happens next:

- Restaurants already live stay live, and checkout keeps working (any accepted version is enough there).
- Admin shows "new version available" to the owner.
- A restaurant that is paused cannot go live again until its owner accepts the current version.

## Changing the privacy-notice template

Bump `PRIVACY_TEMPLATE_VERSION` in `privacyNotice.ts` when the wording changes. The notice is generated on request from the restaurant's Impressum and the platform operator details, so it is never stored per restaurant.
