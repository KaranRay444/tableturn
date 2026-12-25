import { createHash, randomInt, timingSafeEqual } from 'crypto';
import type { Order, TableSession } from './types';

/**
 * Anti-mischief table-session access rules, shared by both stores and the
 * guest route so they can never disagree.
 *
 * The problem: anyone can photograph/scan another table's QR and place a
 * fake order on that table. The layered fix:
 *  1. Session lock — the first guest device to order binds to the session;
 *     a different device is refused until staff approve it.
 *  2. First-order verify — the session's first order is flagged so the
 *     kitchen/waiter glances at the table before Accept fires it.
 *  3. Optional Table PIN — staff open the table, guest enters the PIN once.
 *  4. Rate limits + idempotent clientOrderId (route/store level).
 *  5. Staff can close/kick a fake session instantly.
 */

export function hashDeviceToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** 4-digit session PIN, e.g. "4821". Never printed on the QR sticker. */
export function generatePin(): string {
  return String(randomInt(1000, 10000));
}

function pinMatches(expected: string | null, provided: string | undefined): boolean {
  if (!expected || !provided || provided.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(provided));
}

export type AccessDecision =
  | 'create' // no session yet, PIN mode off — open one and bind this device
  | 'allow' // device already bound (or join window open) — order freely
  | 'claim' // session exists but no device bound yet — bind this device
  | 'join-with-pin' // correct PIN — bind this device
  | 'occupied' // different device, staff approval needed
  | 'pin-required' // PIN mode on, no PIN supplied
  | 'pin-invalid' // PIN mode on, wrong PIN
  | 'not-open' // PIN mode on and staff have not opened the table yet
  | 'billed'; // bill pending payment

export interface AccessInput {
  session: TableSession | null;
  pinModeEnabled: boolean;
  /** Hash of the requesting device token, null when none was sent. */
  deviceTokenHash: string | null;
  pin?: string;
  now?: Date;
}

export function decideGuestAccess(input: AccessInput): AccessDecision {
  const { session, pinModeEnabled, deviceTokenHash, pin } = input;
  const now = input.now ?? new Date();

  if (!session) return pinModeEnabled ? 'not-open' : 'create';
  if (session.status === 'billed') return 'billed';
  if (session.status === 'closed') return pinModeEnabled ? 'not-open' : 'create';

  const bound = session.deviceTokenHashes;
  if (deviceTokenHash && bound.includes(deviceTokenHash)) return 'allow';

  // Staff tapped "Allow new device" — family/friends can join for a bit.
  if (deviceTokenHash && session.joinWindowUntil && session.joinWindowUntil > now) {
    return 'allow';
  }

  if (pinModeEnabled) {
    if (!pin) return 'pin-required';
    return pinMatches(session.pin, pin) ? 'join-with-pin' : 'pin-invalid';
  }

  // PIN mode off: first device claims an unbound session (staff-opened or
  // legacy). Once bound, any other device needs staff approval. A request
  // with no device token at all can never hijack a bound session.
  if (!bound.length) return 'claim';
  return 'occupied';
}

/** True when this device may see the session's orders/bill. */
export function deviceCanView(session: TableSession | null, deviceTokenHash: string | null): boolean {
  if (!session) return true;
  if (!session.deviceTokenHashes.length) return false;
  return Boolean(deviceTokenHash && session.deviceTokenHashes.includes(deviceTokenHash));
}

/* ---------- Serialisers: internal hashes never leave the server ------- */

export function publicOrder(order: Order) {
  const { deviceTokenHash: _hidden, ...rest } = order;
  return rest;
}

export function publicSessionForGuest(session: TableSession | null) {
  if (!session) return null;
  return {
    id: session.id,
    tableId: session.tableId,
    status: session.status,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
  };
}

export function publicSessionForStaff(session: TableSession | null) {
  if (!session) return null;
  return {
    id: session.id,
    restaurantId: session.restaurantId,
    tableId: session.tableId,
    status: session.status,
    openedAt: session.openedAt,
    closedAt: session.closedAt,
    pin: session.pin,
    deviceCount: session.deviceTokenHashes.length,
    pendingDeviceCount: session.pendingDeviceTokenHashes.length,
    joinWindowUntil: session.joinWindowUntil,
  };
}
