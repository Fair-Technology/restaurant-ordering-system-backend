/**
 * One-off: create the derived `-thumb` (logo) / `-card` (cover) variants for shop branding images that were
 * uploaded before the backend started generating them. Those images have a canonical blob but no variant
 * sibling, so a client asking for the variant gets a 404.
 *
 * Dry-run by default; writes only with --apply. Idempotent: a variant that already exists is skipped, so a
 * re-run only does the work that is still missing. Best-effort: one failing image never stops the run.
 *
 *   npx ts-node --transpile-only scripts/backfillBrandingImageVariants.ts --target=<cosmos host> [--apply]
 */
import * as fs from 'fs';
import * as path from 'path';
import type { Shop } from '../src/domain/shop/Shop';
import { ownedBlobPath, shopBrandingFolder } from '../src/infrastructure/storage/blobUrls';
import { LOGO_THUMB_SIZE, COVER_IMAGE_CARD_SIZE, type ExactImageSize } from '../src/domain/images/imageRules';
import { assertScriptTarget } from './deliveryTaxClassMigration';

export interface BrandingVariantCandidate {
  shopId: string;
  shopName: string;
  kind: 'logo' | 'cover';
  path: string; // canonical blob path, e.g. shops/{id}/branding/{imageId}.png
  suffix: string; // 'thumb' for logo, 'card' for cover
  size: ExactImageSize;
  fit: 'cover' | 'contain';
}

/** Every shop-owned branding blob (logo/cover) that could need a derived variant backfilled. */
export function brandingVariantCandidates(shop: Shop): BrandingVariantCandidate[] {
  const candidates: BrandingVariantCandidate[] = [];
  const logoPath = ownedBlobPath(shop.branding?.logoUrl ?? null, shopBrandingFolder(shop.id));
  if (logoPath) {
    candidates.push({ shopId: shop.id, shopName: shop.name, kind: 'logo', path: logoPath, suffix: 'thumb', size: LOGO_THUMB_SIZE, fit: 'contain' });
  }
  const coverPath = ownedBlobPath(shop.branding?.heroImageUrl ?? null, shopBrandingFolder(shop.id));
  if (coverPath) {
    candidates.push({ shopId: shop.id, shopName: shop.name, kind: 'cover', path: coverPath, suffix: 'card', size: COVER_IMAGE_CARD_SIZE, fit: 'cover' });
  }
  return candidates;
}

async function main(): Promise<void> {
  // 1. Load env BEFORE any Cosmos / storage module is required (they read process.env at load time).
  const settingsPath = path.join(__dirname, '..', 'local.settings.json');
  if (fs.existsSync(settingsPath)) {
    const raw = JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
    Object.assign(process.env, raw.Values ?? {});
    console.log('✅ Loaded local.settings.json');
  } else {
    console.warn('⚠️  local.settings.json not found — using defaults (Cosmos emulator)');
  }

  const targetArg = process.argv.find((a) => a.startsWith('--target='))?.slice('--target='.length);
  const apply = process.argv.includes('--apply');
  const host = assertScriptTarget(process.env.COSMOS_DB_ENDPOINT, targetArg);
  console.log(`Target database: ${host} — ${apply ? 'APPLY' : 'dry-run (pass --apply to write)'}`);

  /* eslint-disable @typescript-eslint/no-var-requires */
  const { findAllShops } = require('../src/infrastructure/cosmos/shop/CosmosShopRepository');
  const { getBlobProperties, downloadBlob, uploadBlob } = require('../src/infrastructure/storage/blobStorageHelpers');
  const { normalizeImage, normalizeImageContain } = require('../src/infrastructure/image/normalizeImage');
  const { variantSuffix, IMAGE_FORMAT_BY_EXTENSION } = require('../src/domain/images/imageRules');

  const shops: Shop[] = await findAllShops();

  let checked = 0;
  let missing = 0;
  let backfilled = 0;
  let canonicalMissing = 0;
  let failures = 0;

  for (const shop of shops) {
    for (const candidate of brandingVariantCandidates(shop)) {
      checked++;
      try {
        const variantPath: string = variantSuffix(candidate.path, candidate.suffix);
        if (await getBlobProperties(variantPath)) continue; // already there: nothing to do

        const canonicalProps = await getBlobProperties(candidate.path);
        if (!canonicalProps) {
          canonicalMissing++;
          console.warn(`canonical blob missing, skipping ${shop.name} ${candidate.kind} ${candidate.path}`);
          continue;
        }

        missing++;
        console.log(`${shop.name} ${candidate.kind} ${variantPath}`);
        if (!apply) continue;

        const ext = path.extname(candidate.path).toLowerCase();
        const formatInfo = IMAGE_FORMAT_BY_EXTENSION[ext] as { contentType: string; format: 'jpg' | 'png' | 'webp' } | undefined;
        if (!formatInfo) {
          console.warn(`unrecognised extension "${ext}", skipping ${candidate.path}`);
          continue;
        }

        const bytes: Buffer | null = await downloadBlob(candidate.path);
        if (!bytes) {
          failures++;
          console.error(`FAILED ${shop.name} ${candidate.path}: could not download canonical blob`);
          continue;
        }

        // Zero minSource: the canonical image was already accepted once at upload time.
        const out =
          candidate.fit === 'contain'
            ? await normalizeImageContain(bytes, candidate.size, formatInfo.format)
            : await normalizeImage(bytes, candidate.size, { width: 0, height: 0 }, formatInfo.format);
        if (out.status !== 'ok') {
          failures++;
          console.error(`FAILED ${shop.name} ${candidate.path}: image could not be rendered (${out.status})`);
          continue;
        }

        await uploadBlob(variantPath, out.bytes, formatInfo.contentType);
        backfilled++;
      } catch (e) {
        failures++;
        console.error(`FAILED ${shop.name} ${candidate.path}: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  console.log('');
  console.log(`Shops scanned:                 ${shops.length}`);
  console.log(`Branding images checked:       ${checked}`);
  console.log(`Missing variants found:        ${missing}`);
  console.log(`Variants ${apply ? 'backfilled' : 'that would be backfilled'}: ${apply ? backfilled : missing}`);
  console.log(`Canonical blob missing:        ${canonicalMissing}`);
  console.log(`Failures: ${failures}`);
  if (failures > 0) process.exitCode = 1;
}

if (require.main === module) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
