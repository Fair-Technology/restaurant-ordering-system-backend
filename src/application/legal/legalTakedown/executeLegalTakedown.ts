import { berlinDateOf } from '../../../domain/legal/legalGrace';
import { calendarDaysBetween, legalTakedownItems, LegalTakedownDocument, LegalTakedownItem } from '../../../domain/legal/legalTakedown';
import type { LegalOverdueNotices, LegalOverdueNoticeState, Shop } from '../../../domain/shop/Shop';
import { findAllShops, findShopById, updateShop } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { sendEmail } from '../../../infrastructure/email/emailSender';
import { declineWaitingOrdersForShop } from '../../order/_shared/declineWaitingOrders';
import { logAudit } from '../../_shared/auditHelpers';
import { errorBrief } from '../../_shared/errorBrief';
import { ownerRecipients } from '../../usage/orderLimitWarnings';
import { buildLegalAppearedEmail, buildLegalReminderEmail, buildLegalTakedownEmail } from './legalTakedownEmail';

export interface LegalTakedownResult {
  shopsTakenOffline: number;
  /** Waiting (PLACED) orders declined by the takedowns. */
  ordersDeclined: number;
  emailsSent: number;
  /** Shops that failed this run; the next run retries them. */
  failures: number;
}

const SYSTEM_ACTOR = { actorType: 'system' as const, actorId: 'legalTakedown' };

const NOTICE_KEY: Record<LegalTakedownDocument, keyof LegalOverdueNotices> = {
  dpa: 'dpa',
  privacy_notice: 'privacyNotice',
  platform_terms: 'platformTerms',
};

type Moment = 'appeared' | '14d' | '3d';
interface PendingEmail {
  document: LegalTakedownDocument;
  moment: Moment;
  deadline: string;
}
interface ShopPlan {
  /** Documents taking the shop offline now; empty = no takedown. Only ever filled for a running shop. */
  takedown: LegalTakedownItem[];
  notices: LegalOverdueNotices;
  noticesChanged: boolean;
  emails: PendingEmail[];
}

/**
 * Decides, for one shop and one day, which documents take it offline and which warning emails are due.
 * Pure: the same shop and `now` always give the same plan, and a plan applied makes the next plan empty.
 *
 * Per document the warnings are "due so far", like the payment-grace emails: a missed run still sends the
 * warning once, never twice. At most ONE email goes out per document per run (the most urgent due one); the
 * flags of every due moment are set, so an earlier moment that was skipped over is not sent late.
 * A document already overdue sends no warning (the takedown email names it). A new version of the document
 * re-arms all three flags.
 */
function planShop(shop: Shop, items: LegalTakedownItem[], now: Date): ShopPlan {
  const today = berlinDateOf(now);
  const notices: LegalOverdueNotices = { ...shop.legalOverdueNotices };
  const emails: PendingEmail[] = [];
  let noticesChanged = false;

  for (const item of items) {
    if (!item.needsAcceptance || item.appliesFrom === null) continue; // nothing to warn about / blocking at once
    const key = NOTICE_KEY[item.document];
    const prev = notices[key];
    const state: LegalOverdueNoticeState =
      prev?.version === item.version ? { ...prev } : { version: item.version, appeared: false, day14: false, day3: false };
    const daysLeft = calendarDaysBetween(today, item.appliesFrom);

    if (item.blocking) {
      state.appeared = state.day14 = state.day3 = true; // the takedown email covers it
    } else {
      const due = { appeared: true, day14: daysLeft <= 14, day3: daysLeft <= 3 };
      const unsent = {
        appeared: due.appeared && !state.appeared,
        day14: due.day14 && !state.day14,
        day3: due.day3 && !state.day3,
      };
      const moment: Moment | null = unsent.day3 ? '3d' : unsent.day14 ? '14d' : unsent.appeared ? 'appeared' : null;
      if (moment) emails.push({ document: item.document, moment, deadline: item.appliesFrom });
      state.appeared = state.appeared || due.appeared;
      state.day14 = state.day14 || due.day14;
      state.day3 = state.day3 || due.day3;
    }
    if (JSON.stringify(prev) !== JSON.stringify(state)) {
      notices[key] = state;
      noticesChanged = true;
    }
  }

  const takedown = shop.isPaused === false ? items.filter((i) => i.blocking) : [];
  return { takedown, notices, noticesChanged, emails };
}

const isEmpty = (p: ShopPlan) => p.takedown.length === 0 && !p.noticesChanged && p.emails.length === 0;

/**
 * The daily legal-overdue takedown (SPECS §15 "Running shops: the takedown").
 *
 * For every restaurant that is running (`isPaused === false`) it takes the shop offline when the DPA, the
 * generated privacy notice or the platform terms are past their deadline unaccepted: `isPaused: true` (the read
 * path diners already use) plus `offlineLegalOverdue`/`offlineLegalOverdueAt` as the why, a `shop.legal_takedown`
 * audit entry, the declining of orders still waiting, and an email to the owners. Orders already accepted (any
 * state past PLACED) are untouched: `declineWaitingOrdersForShop` only ever lists PLACED orders. A new checkout
 * is refused by the same `isPaused` checks as for an owner pause or a superadmin takedown.
 *
 * It also sends the warning emails (new version / 14 days / 3 days before the deadline), once per version, and
 * keeps doing so for a shop this job took offline, for the documents that did not cause it.
 *
 * Idempotent with no extra cursor: a shop taken offline is no longer running, and the warning flags are saved on
 * the shop BEFORE each email, so a crash loses one email rather than repeating it. One shop's failure never
 * stops the rest. The platform identity and terms are read once per run.
 */
export async function executeLegalTakedown(input: { now: Date }): Promise<LegalTakedownResult> {
  const { now } = input;
  const nowIso = now.toISOString();
  const result: LegalTakedownResult = { shopsTakenOffline: 0, ordersDeclined: 0, emailsSent: 0, failures: 0 };

  let shops: Shop[];
  let identity: Awaited<ReturnType<typeof getPlatformLegalIdentity>>;
  let platformTerms: Awaited<ReturnType<typeof getPlatformTerms>>;
  try {
    [shops, identity, platformTerms] = await Promise.all([findAllShops(), getPlatformLegalIdentity(), getPlatformTerms()]);
  } catch (err) {
    console.error('[legalTakedown:error] could not load shops or platform legal data', errorBrief(err));
    return { ...result, failures: 1 };
  }

  const url = (shopId: string) => `${process.env.ADMIN_APP_URL ?? 'http://localhost:5174'}/shops/${shopId}/legal`;
  /** Never throws: a failed email is logged and the loop carries on. */
  const notifyOwners = async (shop: Shop, tag: string, content: ReturnType<typeof buildLegalTakedownEmail>) => {
    try {
      const to = await ownerRecipients(shop);
      if (to.length === 0) return;
      await sendEmail({ to, ...content, replyTo: null, tag });
      result.emailsSent += 1;
    } catch (err) {
      console.error('[legalTakedown:error] email', tag, shop.id, errorBrief(err));
    }
  };

  // Running shops, plus shops this job took offline (their other documents keep their warnings).
  const candidates = shops.filter((s) => s.isDeleted !== true && (s.isPaused === false || s.offlineLegalOverdue === true));

  for (const listed of candidates) {
    try {
      if (isEmpty(planShop(listed, legalTakedownItems(listed, identity, platformTerms, now), now))) continue;

      // Something to do: decide again on a fresh read, so a change made since the list was taken wins.
      const shop = await findShopById(listed.id);
      if (!shop || shop.isDeleted === true) continue;
      const plan = planShop(shop, legalTakedownItems(shop, identity, platformTerms, now), now);
      if (isEmpty(plan)) continue;

      const takingDown = plan.takedown.length > 0;
      const next: Shop = {
        ...shop,
        ...(plan.noticesChanged && { legalOverdueNotices: plan.notices }),
        ...(takingDown && { isPaused: true, offlineLegalOverdue: true, offlineLegalOverdueAt: nowIso, updatedAt: nowIso }),
      };
      await updateShop(next);

      if (takingDown) {
        result.shopsTakenOffline += 1;
        console.log(
          `[legalTakedown] action=shop.legal_takedown shopId=${shop.id} documents=${plan.takedown.map((i) => i.document).join(',')}`,
        );
        await logAudit({
          shopId: shop.id,
          ...SYSTEM_ACTOR,
          action: 'shop.legal_takedown',
          entityType: 'shop',
          entityId: shop.id,
          entityName: shop.name,
          changes: [
            { field: 'isPaused', from: shop.isPaused, to: true },
            { field: 'offlineLegalOverdue', from: shop.offlineLegalOverdue === true, to: true },
          ],
        });
        // Only PLACED orders are declined; accepted ones (anything past PLACED) carry on normally. Never throws.
        const declined = await declineWaitingOrdersForShop(next, now);
        result.ordersDeclined += declined;
        if (declined > 0) console.log('[legalTakedown] declined waiting orders', shop.id, declined);
        await notifyOwners(
          shop,
          'legal_overdue_takedown',
          buildLegalTakedownEmail({ shop, documents: plan.takedown.map((i) => i.document), date: berlinDateOf(now), url: url(shop.id) }),
        );
      }

      for (const e of plan.emails) {
        const tag = e.moment === 'appeared' ? 'legal_overdue_appeared' : `legal_overdue_${e.moment}`;
        const content =
          e.moment === 'appeared'
            ? buildLegalAppearedEmail({ shop, document: e.document, deadline: e.deadline, url: url(shop.id) })
            : buildLegalReminderEmail({ shop, document: e.document, deadline: e.deadline, days: e.moment === '14d' ? 14 : 3, url: url(shop.id) });
        await notifyOwners(shop, tag, content);
      }
    } catch (err) {
      result.failures += 1;
      console.error(`[legalTakedown:error] shopId=${listed.id}`, errorBrief(err));
    }
  }
  return result;
}
