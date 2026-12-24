import type { OrderStatus, StaffRole } from './types';

/**
 * Order lifecycle:
 *
 *   placed ──▶ accepted ──▶ preparing ──▶ ready ──▶ served ──▶ billed ──▶ paid
 *      │           │
 *      └───────────┴──▶ cancelled
 *
 * `billed` and `paid` are not set directly by staff endpoints: billing a
 * session moves its served orders to `billed`, and a verified payment
 * (Razorpay webhook, or cash recorded by the cashier) moves them to `paid`.
 * The transition table still lists them so every status change in the system
 * goes through one validation point.
 */
export const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  placed: ['accepted', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready'],
  ready: ['served'],
  served: ['billed'],
  billed: ['paid'],
  paid: [],
  cancelled: [],
};

/** Which staff roles may perform each transition through the staff API. */
export const TRANSITION_ROLES: Partial<Record<OrderStatus, StaffRole[]>> = {
  accepted: ['kitchen', 'admin'],
  preparing: ['kitchen', 'admin'],
  ready: ['kitchen', 'admin'],
  served: ['waiter', 'admin'],
  cancelled: ['waiter', 'cashier', 'admin'],
};

/** Statuses a staff member is allowed to set directly via PATCH. */
export const STAFF_SETTABLE: OrderStatus[] = [
  'accepted',
  'preparing',
  'ready',
  'served',
  'cancelled',
];

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function isTerminal(status: OrderStatus): boolean {
  return TRANSITIONS[status].length === 0;
}

/** Orders still needing kitchen attention, oldest first (the KOT queue). */
export const KITCHEN_QUEUE_STATUSES: OrderStatus[] = ['placed', 'accepted', 'preparing'];
