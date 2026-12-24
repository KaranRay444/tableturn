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
  date: string;
  ordersPlaced: number;
  ordersByStatus: Record<string, number>;
  billsPaid: number;
  revenuePaise: number;
  topItems: Array<{ name: string; quantity: number; revenuePaise: number }>;
}
