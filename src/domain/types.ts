export type StaffRole = 'admin' | 'waiter' | 'kitchen' | 'cashier';

export type OrderStatus =
  | 'placed'
  | 'accepted'
  | 'preparing'
  | 'ready'
  | 'served'
  | 'billed'
  | 'paid'
  | 'cancelled';

export type SessionStatus = 'open' | 'billed' | 'closed';
export type BillStatus = 'unpaid' | 'paid';

export interface Restaurant {
  id: string;
  name: string;
  /** GST rate in basis points, e.g. 500 = 5%. Split evenly into CGST + SGST. */
  gstRateBps: number;
  /**
   * Optional Table PIN mode (admin toggle, default off). When on, staff
   * open the table and tell the guest a 4-digit session PIN; the guest
   * enters it once to bind their phone to the session.
   */
  pinModeEnabled: boolean;
  /** Owner switch: disabled restaurants cannot take guest orders or staff logins. */
  isActive: boolean;
  /** Manual plan label set by the owner (trial/active/paused…), no gateway. */
  planStatus: string;
  createdAt: Date;
}

export interface DiningTable {
  id: string;
  restaurantId: string;
  label: string;
  qrToken: string;
  createdAt: Date;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string | null;
  pricePaise: number;
  category: string;
  isAvailable: boolean;
  /** Green-dot veg marking; false renders the non-veg mark. */
  isVeg: boolean;
  /** 0 = not spicy … 3 = extra hot. Null when not applicable (drinks, desserts). */
  spiceLevel: number | null;
  /** Typical kitchen prep time in minutes. Null when unknown. */
  prepMinutes: number | null;
  /** Photo URL (https) or small data:image URL uploaded by staff. Null = illustration. */
  imageUrl: string | null;
  createdAt: Date;
}

export interface StaffUser {
  id: string;
  restaurantId: string;
  email: string;
  passwordHash: string;
  role: StaffRole;
  createdAt: Date;
}

export interface TableSession {
  id: string;
  restaurantId: string;
  tableId: string;
  status: SessionStatus;
  openedAt: Date;
  closedAt: Date | null;
  /**
   * Anti-mischief session lock: SHA-256 hashes of guest device tokens
   * allowed to order in this session. The first device to order binds
   * itself; a different phone scanning the same QR cannot order until
   * staff approve it (or it enters the session PIN). Hashes only —
   * raw device tokens are never stored or returned.
   */
  deviceTokenHashes: string[];
  /** Devices that tried to order and are waiting for staff approval. */
  pendingDeviceTokenHashes: string[];
  /** Staff "allow new device" window: new devices may join until then. */
  joinWindowUntil: Date | null;
  /** 4-digit PIN for this session only; regenerated every session. */
  pin: string | null;
}

export interface OrderItem {
  id: string;
  orderId: string;
  menuItemId: string;
  /** Name and price are snapshotted so later menu edits never rewrite history. */
  name: string;
  pricePaise: number;
  quantity: number;
  note: string | null;
}

export interface Order {
  id: string;
  restaurantId: string;
  sessionId: string;
  tableId: string;
  status: OrderStatus;
  items: OrderItem[];
  /** First order of a table session — kitchen verifies the table before Accept. */
  isFirstInSession: boolean;
  /** Guest-generated idempotency key; a retry/double-tap returns this order. */
  clientOrderId: string | null;
  /** Internal: hash of the ordering device. Never serialised to clients. */
  deviceTokenHash: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface Bill {
  id: string;
  restaurantId: string;
  sessionId: string;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalPaise: number;
  status: BillStatus;
  razorpayOrderId: string | null;
  razorpayPaymentId: string | null;
  paymentMethod: 'online' | 'cash' | null;
  createdAt: Date;
  paidAt: Date | null;
}

export interface DaySummary {
  /** Business date in Asia/Kolkata (IST), YYYY-MM-DD. */
  date: string;
  timezone: 'Asia/Kolkata';
  ordersPlaced: number;
  ordersByStatus: Record<string, number>;
  billsPaid: number;
  /** Total collected (incl. GST) from bills paid on this IST date. */
  revenuePaise: number;
  subtotalPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  cashBills: number;
  cashPaise: number;
  onlineBills: number;
  onlinePaise: number;
  avgBillPaise: number;
  /** Every item sold that day (non-cancelled orders), best sellers first. */
  items: Array<{ name: string; quantity: number; revenuePaise: number }>;
  topItems: Array<{ name: string; quantity: number; revenuePaise: number }>;
  /** 24 buckets by IST hour: orders placed + revenue collected in that hour. */
  hourly: Array<{ hour: number; orders: number; revenuePaise: number }>;
}
