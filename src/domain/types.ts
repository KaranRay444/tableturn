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
