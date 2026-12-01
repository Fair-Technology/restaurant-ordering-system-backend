import { legalOf } from '../../domain/legal/legalTexts';
import { menuLanguagesOf } from '../../domain/menu/menuLanguage';
import type { Shop } from '../../domain/shop/Shop';
import { limitOf } from '../../domain/subscription/entitlements';
import { crossedLevels } from '../../domain/usage/orderLimit';
import type { ShopUsage } from '../../domain/usage/ShopUsage';
import { findUserById } from '../../infrastructure/cosmos/user/CosmosUserRepository';
import { sendEmail } from '../../infrastructure/email/emailSender';
import { loadEntitlements } from '../_shared/entitlements';
import { PLAN_LIMIT_KEYS } from '../_shared/planLimitKeys';
import { render } from '../order/notifications/emailTemplates';
import type { OrderEmailContent } from '../order/notifications/emailTemplates';
import { errorBrief } from '../_shared/errorBrief';
import { orderLimitTextsFor } from './translations';

export function buildOrderLimitEmail(input: {
  shop: Pick<Shop, 'name' | 'menuLanguages'>;
  level: 80 | 90 | 95 | 100;
  count: number;
  limit: number;
  subscriptionUrl: string;
}): OrderEmailContent {
  const { shop, level, count, limit, subscriptionUrl } = input;
  const t = orderLimitTextsFor(menuLanguagesOf(shop)[0]);
  const stopped = level === 100;
  const subject = stopped ? t.stoppedSubject(shop.name) : t.percentSubject(shop.name, level);
  const second = stopped ? t.stoppedSecond : t.limitSecond(limit);
  return render(subject, [
    { type: 'p', text: t.acceptedCount(count, limit) },
    { type: 'p', text: second },
    { type: 'p', text: `${t.changePlan}: ${subscriptionUrl}` },
  ]);
}

/** Active owners' email addresses; the Impressum address when no owner has one. */
export async function ownerRecipients(shop: Pick<Shop, 'members' | 'legal'>): Promise<string[]> {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const m of shop.members) {
    if (!m.isActive || m.role !== 'owner') continue;
    const email = (await findUserById(m.userId))?.email?.trim();
    if (!email || seen.has(email.toLowerCase())) continue;
    seen.add(email.toLowerCase());
    emails.push(email);
  }
  if (emails.length > 0) return emails;
  const fallback = legalOf(shop).impressum?.email?.trim();
  return fallback ? [fallback] : [];
}

/** After an accepted order is counted: emails the owners when this order crossed 80/90/95/100%. Never throws. */
export async function notifyOrderLimitThresholds(shop: Shop, after: ShopUsage, now: Date): Promise<void> {
  try {
    const limit = limitOf(await loadEntitlements(shop.id, now), PLAN_LIMIT_KEYS.ORDERS_PER_MONTH);
    const levels = crossedLevels(after.acceptedOrderCount - 1, after.acceptedOrderCount, limit);
    if (limit === null || levels.length === 0) return;
    const to = await ownerRecipients(shop);
    if (to.length === 0) return;
    const url = `${process.env.ADMIN_APP_URL ?? 'http://localhost:5174'}/shops/${shop.id}/subscription`;
    await sendEmail({
      to,
      ...buildOrderLimitEmail({ shop, level: levels[levels.length - 1], count: after.acceptedOrderCount, limit, subscriptionUrl: url }),
      replyTo: null,
      tag: 'order_limit_warning',
    });
  } catch (err: unknown) {
    console.error('[email:error]', 'order_limit_warning', errorBrief(err));
  }
}
