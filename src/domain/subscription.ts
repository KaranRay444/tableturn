import { istDateString } from './daySummary';
import type { Restaurant, SubscriptionStatus } from './types';

/**
 * Monthly subscription view (Karan, 29 Dec 2026). Pricing is TBD by Karan,
 * so amount may be unset (free/trial). Expiry produces a WARNING only —
 * the restaurant is never hard-blocked by subscription state.
 */
export interface SubscriptionView {
  /** Monthly amount in paise; null = not set yet (free/trial). */
  amountPaise: number | null;
  /** Effective status: past renewal date reads as 'expired'. */
  status: SubscriptionStatus;
  storedStatus: SubscriptionStatus;
  startDate: string | null;
  /** Next due / renewal date, YYYY-MM-DD. */
  renewalDate: string | null;
  lastPaidDate: string | null;
  lastPaidMethod: string | null;
  /** Days until renewal (negative = overdue); null when no renewal date. */
  daysLeft: number | null;
  /** True when expired or due within 5 days — show a warning, never lock. */
  warning: boolean;
  warningText: string | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function addOneMonth(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, d)); // m is 1-based here => next month
  // Clamp month-end overflow (31 Jan -> 28 Feb, not 3 Mar).
  if (next.getUTCDate() !== d) next.setUTCDate(0);
  return next.toISOString().slice(0, 10);
}

export function subscriptionView(restaurant: Restaurant, today = istDateString(new Date())): SubscriptionView {
  const stored = restaurant.subscriptionStatus;
  const renewal = restaurant.subscriptionRenewalDate;
  let daysLeft: number | null = null;
  if (renewal) {
    daysLeft = Math.round((Date.parse(renewal) - Date.parse(today)) / DAY_MS);
  }
  const pastDue = daysLeft !== null && daysLeft < 0 && stored !== 'paused';
  const status: SubscriptionStatus = pastDue ? 'expired' : stored;
  const warning = status === 'expired' || (daysLeft !== null && daysLeft <= 5 && stored !== 'paused');
  const warningText =
    status === 'expired'
      ? 'Subscription renewal due ho gaya hai — owner se baat karke renew kar lo. Kaam abhi bhi chal raha hai, kuchh band nahi hua.'
      : warning
        ? `Subscription ${daysLeft === 0 ? 'aaj' : `${daysLeft} din me`} renew hoga — owner se baat kar lo.`
        : null;
  return {
    amountPaise: restaurant.subscriptionAmountPaise,
    status,
    storedStatus: stored,
    startDate: restaurant.subscriptionStartDate,
    renewalDate: renewal,
    lastPaidDate: restaurant.subscriptionLastPaidDate,
    lastPaidMethod: restaurant.subscriptionLastPaidMethod,
    daysLeft,
    warning,
    warningText,
  };
}
