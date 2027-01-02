import type {
  AuditLogEntry,
  Bill,
  BillPayment,
  BillSplit,
  DayClose,
  DietType,
  GuestCall,
  GuestCallType,
  MenuAddon,
  MenuVariant,
  OrderType,
  PendingOrderRequest,
  SessionConfirmMode,
  PrintLog,
  DaySummary,
  PaymentSmsEvidence,
  PaymentMethod,
  PaymentRejectReason,
  SubscriptionStatus,
  DiningTable,
  MenuItem,
  Order,
  OrderStatus,
  Restaurant,
  StaffRole,
  StaffUser,
  TableSession,
} from '../domain/types';

export interface MenuItemInput {
  name: string;
  description: string | null;
  pricePaise: number;
  category: string;
  isVeg?: boolean;
  dietType?: DietType;
  variants?: MenuVariant[];
  addons?: MenuAddon[];
  spiceLevel?: number | null;
  prepMinutes?: number | null;
  imageUrl?: string | null;
}

export interface RestaurantPatch {
  name?: string;
  gstRateBps?: number;
  isActive?: boolean;
  planStatus?: string;
  upiId?: string | null;
  acceptUpi?: boolean;
  acceptCash?: boolean;
  acceptCard?: boolean;
  subscriptionAmountPaise?: number | null;
  subscriptionStatus?: SubscriptionStatus;
  subscriptionStartDate?: string | null;
  subscriptionRenewalDate?: string | null;
  subscriptionLastPaidDate?: string | null;
  subscriptionLastPaidMethod?: string | null;
  isOpen?: boolean;
  openingHoursNote?: string | null;
  logoUrl?: string | null;
  receiptFooter?: string | null;
  gstin?: string | null;
  smsWebhookToken?: string | null;
  lastSmsAt?: Date | null;
  lastSmsStatus?: string | null;
  printPaperSize?: '58' | '80' | 'a4';
  printAutoBill?: boolean;
  printAutoKot?: boolean;
  printCopies?: number;
  receiptHeader?: string | null;
  printShowLogo?: boolean;
  printShowGstin?: boolean;
  printShowTableOrder?: boolean;
  printDuplicateWatermark?: boolean;
  maxBillPrints?: number;
  maxQtyPerItem?: number;
  maxItemsPerOrder?: number;
  maxQtyPerOrder?: number;
  maxActiveOrdersPerTable?: number;
  minOrderAmountPaise?: number | null;
  fssai?: string | null;
  packagingChargePaise?: number;
  roundOffEnabled?: boolean;
  discountStaffLimitPercent?: number;
  serviceChargeEnabled?: boolean;
  sessionConfirmMode?: SessionConfirmMode;
}

export interface NewOrderItem {
  menuItemId: string;
  name: string;
  pricePaise: number;
  quantity: number;
  note: string | null;
  variantName?: string | null;
  addons?: Array<{ name: string; pricePaise: number }>;
}

/** Bill par lagne wale adjustments (discount/service/packaging/NC/void). */
export interface BillPatch {
  discountPaise?: number;
  discountReason?: string | null;
  discountByStaffId?: string | null;
  discountApprovedByStaffId?: string | null;
  serviceChargePaise?: number;
  isNc?: boolean;
  status?: 'unpaid' | 'paid' | 'void';
  voidReason?: string | null;
  voidByStaffId?: string | null;
  voidAt?: Date | null;
  refundMethod?: import('../domain/types').PaymentMethod | null;
}

/** Anti-mischief context for a guest order (see domain/sessionAccess). */
export type PlaceGuestOrderResult =
  | { kind: 'order'; session: TableSession; order: Order; duplicate: boolean }
  | { kind: 'pending'; session: TableSession; request: PendingOrderRequest; duplicate: boolean };

export interface GuestOrderContext {
  deviceToken?: string;
  pin?: string;
  clientOrderId?: string;
}

/**
 * Persistence boundary. Two implementations:
 *  - PgStore (production, Neon/Postgres)
 *  - MemoryStore (demo mode + tests, no database needed)
 *
 * Operations that must be atomic (placing an order into a table session,
 * billing a session, marking a bill paid) are single store methods so each
 * implementation can guard them properly: a transaction with row locks in
 * Postgres, a per-table mutex in memory.
 */
export interface Store {
  init(): Promise<void>;
  close(): Promise<void>;

  createRestaurant(name: string, gstRateBps: number, planStatus?: string): Promise<Restaurant>;
  getRestaurant(id: string): Promise<Restaurant | null>;
  /** Owner dashboard: every restaurant, oldest first. */
  listRestaurants(): Promise<Restaurant[]>;
  updateRestaurant(id: string, patch: RestaurantPatch): Promise<Restaurant | null>;
  /** Admin toggle for Table PIN mode. Null when restaurant unknown. */
  setPinModeEnabled(restaurantId: string, enabled: boolean): Promise<Restaurant | null>;

  createTable(
    restaurantId: string,
    label: string,
    opts?: { capacity?: number | null; section?: string | null },
  ): Promise<DiningTable>;
  updateTable(
    id: string,
    patch: { label?: string; capacity?: number | null; section?: string | null; isActive?: boolean },
  ): Promise<DiningTable | null>;
  listTables(restaurantId: string): Promise<DiningTable[]>;
  getTableByQrToken(qrToken: string): Promise<DiningTable | null>;
  /**
   * Replace a table's QR token with a fresh unguessable one. The old token
   * stops working immediately — this is how a photographed/shared QR code
   * is revoked. Also called automatically when a bill is paid and the
   * session closes. Null when the table is unknown.
   */
  rotateQrToken(tableId: string): Promise<DiningTable | null>;

  createMenuItem(restaurantId: string, input: MenuItemInput): Promise<MenuItem>;
  /** Patch editable menu fields (price, description, badges…). Null if unknown. */
  updateMenuItem(id: string, patch: Partial<MenuItemInput>): Promise<MenuItem | null>;
  listMenu(restaurantId: string): Promise<MenuItem[]>;
  getMenuItem(id: string): Promise<MenuItem | null>;
  /** Toggle whether guests can order an item. Null when the item is unknown. */
  setMenuItemAvailability(id: string, isAvailable: boolean): Promise<MenuItem | null>;

  createStaff(
    restaurantId: string,
    email: string,
    passwordHash: string,
    role: StaffRole,
  ): Promise<StaffUser>;
  getStaffByEmail(email: string): Promise<StaffUser | null>;
  listStaff(restaurantId: string): Promise<StaffUser[]>;
  updateStaffPassword(id: string, passwordHash: string): Promise<StaffUser | null>;
  getStaffById(id: string): Promise<StaffUser | null>;
  /** Malik staff ka naam + 4-digit PIN set/reset karta hai (pinHash null = PIN hatao). */
  updateStaffPin(id: string, pinHash: string | null, displayName?: string | null): Promise<StaffUser | null>;
  /** Remove a staff login entirely. False when the id is unknown. */
  deleteStaff(id: string): Promise<boolean>;

  getOpenSession(tableId: string): Promise<TableSession | null>;
  getSession(id: string): Promise<TableSession | null>;
  /** Every non-closed session in the restaurant (the staff floor view). */
  listOpenSessions(restaurantId: string): Promise<TableSession[]>;
  listOrdersBySession(sessionId: string): Promise<Order[]>;

  /**
   * Staff open a table (needed first in PIN mode): creates the session with
   * a fresh PIN, or returns the existing open session. The PIN is shown in
   * the staff app and told to the guest; it is never printed on the QR.
   */
  openTableSession(table: DiningTable): Promise<{ session: TableSession; created: boolean }>;

  /**
   * Staff approve new device(s) for a session: pending devices become
   * allowed; when none are pending, a 5-minute join window opens so the
   * next phone to scan can join. Null when the session is unknown/closed.
   */
  approveDeviceJoin(sessionId: string): Promise<TableSession | null>;

  /** Staff reject waiting device(s): pending list cleared, join window closed. */
  rejectDeviceJoin(sessionId: string): Promise<TableSession | null>;

  /** Fresh PIN for the session (old PIN stops working). Null if unknown. */
  regenerateSessionPin(sessionId: string): Promise<TableSession | null>;

  /**
   * Staff close/kick a session instantly (fake order): cancels its unpaid
   * orders, drops any unpaid bill, frees the table. Null if unknown.
   */
  closeSession(
    sessionId: string,
  ): Promise<{ session: TableSession; cancelledOrderIds: string[] } | null>;

  /**
   * Atomically reuse the table's open session (or open a new one) and insert
   * the order. Pehla device primary banta hai, wahi device bina rukawat
   * repeat order karta hai. Dusra device: malik mode ke hisaab se —
   * confirm (default) me order pending request ban kar staff ke paas jaata
   * hai (kind: 'pending', table block nahi hoti), strict me TABLE_OCCUPIED,
   * open me seedha jud jaata hai. Bill pending par naya order staff-confirm
   * + bill-clear tak hold. Refusal codes: SESSION_BILLED (strict),
   * TABLE_OCCUPIED (strict/anonymous), PENDING_EXISTS, REJECT_COOLDOWN,
   * PIN_REQUIRED, PIN_INVALID, TABLE_NOT_OPEN.
   */
  placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
    context?: GuestOrderContext,
  ): Promise<PlaceGuestOrderResult>;

  /* ---- Dubara-order staff confirmation (29 Dec 2026) ---- */
  /** Active requests: pending + approved-hold (bill clear ka wait). */
  listPendingOrderRequests(restaurantId: string): Promise<PendingOrderRequest[]>;
  getPendingOrderRequest(id: string): Promise<PendingOrderRequest | null>;
  /**
   * Staff Allow/Reject — atomic (table lock / row lock).
   * Allow + session open = device bind + order turant banta hai.
   * Allow + bill pending = approved-hold, order bill clear par banega.
   * Reject = order banta hi nahi.
   */
  decidePendingOrderRequest(
    id: string,
    action: 'allow' | 'reject',
    staffId: string,
  ): Promise<{ request: PendingOrderRequest; order: Order | null; session: TableSession | null }>;
  /** 2 minute baad customer staff ko reminder bhej sakta hai. */
  remindPendingOrderRequest(
    id: string,
    deviceTokenHash: string,
  ): Promise<{ request: PendingOrderRequest; reminded: boolean } | null>;
  /**
   * Guest poll: approved-hold ka bill clear ho gaya ho to naya session +
   * order atomically banta hai; warna request jaisa hai waisa laut-ta hai.
   */
  finalizePendingOrderRequest(
    id: string,
    deviceTokenHash: string,
  ): Promise<{ request: PendingOrderRequest; order: Order | null; session: TableSession | null } | null>;

  getOrder(id: string): Promise<Order | null>;
  updateOrderStatus(
    id: string,
    status: OrderStatus,
    cancel?: { reason: string; by: string },
  ): Promise<Order>;
  listKitchenQueue(restaurantId: string): Promise<Order[]>;
  listActiveOrders(restaurantId: string): Promise<Order[]>;

  /**
   * Bill a session: totals computed from its non-cancelled orders, served
   * orders move to `billed`, session moves to `billed`. Caller validates
   * that no order is still in flight.
   */
  createBill(session: TableSession, gstRateBps: number): Promise<Bill>;
  getBill(id: string): Promise<Bill | null>;
  getBillBySession(sessionId: string): Promise<Bill | null>;
  attachRazorpayOrder(billId: string, razorpayOrderId: string): Promise<Bill>;
  getBillByRazorpayOrderId(razorpayOrderId: string): Promise<Bill | null>;

  /**
   * Guest claims a direct-UPI payment ("payment ho gaya", optional UTR).
   * Amount is always the server bill total — never client-supplied.
   * Throws coded errors: BILL_PAID, DUPLICATE_UTR (same UTR already on
   * another bill of this restaurant, pending or paid).
   */
  claimBillPayment(billId: string, utr: string | null): Promise<Bill>;

  /**
   * Staff reject a pending claim (payment not seen / wrong amount).
   * Bill stays unpaid, rejected count + reason recorded for audit.
   */
  rejectPaymentClaim(billId: string, reason: PaymentRejectReason): Promise<Bill>;

  /** Pending UPI claims for the staff board, oldest first, with table label. */
  listPendingPaymentClaims(
    restaurantId: string,
  ): Promise<Array<{ bill: Bill; tableLabel: string; sessionId: string }>>;

  /**
   * Mark a bill paid and close its session. Idempotent: a second call for an
   * already-paid bill returns { alreadyPaid: true } and changes nothing.
   * opts.utr / opts.verifiedByStaffId record the manual-verification audit;
   * a UTR already used on another bill throws DUPLICATE_UTR.
   */
  markBillPaid(
    billId: string,
    method: PaymentMethod,
    razorpayPaymentId: string | null,
    opts?: { utr?: string | null; verifiedByStaffId?: string | null },
  ): Promise<{ bill: Bill; alreadyPaid: boolean }>;

  /**
   * Record a webhook event id. Returns false when the event was already
   * processed, which is how duplicate deliveries are dropped.
   */
  recordWebhookEvent(eventId: string, eventType: string): Promise<boolean>;

  /**
   * Record a parsed bank credit SMS. Same bodyHash again for the
   * restaurant returns { duplicate: true } and stores nothing new.
   */
  recordPaymentSms(input: {
    restaurantId: string;
    sender: string;
    amountPaise: number;
    utr: string | null;
    bank: string | null;
    bodyHash: string;
    redactedBody: string;
    receivedAt: Date;
  }): Promise<{ evidence: PaymentSmsEvidence; duplicate: boolean }>;

  updatePaymentSmsEvidence(
    id: string,
    patch: { status: PaymentSmsEvidence['status']; matchedBillId: string | null },
  ): Promise<PaymentSmsEvidence | null>;

  /** Recent SMS evidence (newest first) for the staff claims board. */
  listPaymentSmsEvidence(restaurantId: string, limit: number): Promise<PaymentSmsEvidence[]>;

  /** Unpaid bills with table label (SMS evidence one-tap confirm targets). */
  listUnpaidBills(
    restaurantId: string,
  ): Promise<Array<{ bill: Bill; tableLabel: string; sessionId: string }>>;

  daySummary(restaurantId: string, date: string): Promise<DaySummary>;

  /**
   * Most recent PAID bill for a table with its session + orders, so the
   * guest who paid can still see/print the receipt after the session
   * closes. Callers must check the device hash against the session
   * before exposing it to a guest.
   */
  /**
   * Demo reset support (owner-only route): delete ONLY this restaurant's
   * transactional data — bills (+splits/claims), orders, sessions, SMS
   * evidence. Menu/tables/staff/restaurant row stay; caller re-seeds.
   */
  resetRestaurantData(restaurantId: string): Promise<{
    bills: number; orders: number; sessions: number; smsEvidence: number;
  }>;
  deleteMenuItem(id: string): Promise<boolean>;
  deleteTable(id: string): Promise<boolean>;

  /** Split bill into exactly 2 hisse (amounts must sum to bill total). */
  createBillSplits(billId: string, amountsPaise: number[]): Promise<BillSplit[]>;
  listBillSplits(billId: string): Promise<BillSplit[]>;
  /**
   * Collect one hissa. When every hissa is paid the bill itself is marked
   * paid (method = last hissa's method) and the session closes.
   */
  payBillSplit(
    splitId: string,
    method: PaymentMethod,
    staffId: string | null,
  ): Promise<{ split: BillSplit; bill: Bill; billPaid: boolean } | null>;

  /** Print log: kitni baar print hua + naya print record karo. */
  listPrintLogs(kind: 'bill' | 'kot', refId: string): Promise<PrintLog[]>;
  recordPrint(input: {
    restaurantId: string; kind: 'bill' | 'kot'; refId: string;
    reason: string | null; printedByStaffId: string | null;
    printedByEmail: string | null; override: boolean;
  }): Promise<PrintLog>;

  getLastPaidBillForTable(
    tableId: string,
  ): Promise<{ bill: Bill; session: TableSession; orders: Order[] } | null>;

  /* ---- P0 (29 Dec 2026) ---- */
  /** Bill adjustments save + totals recompute (discount GST se pehle). */
  updateBillAdjustments(billId: string, patch: BillPatch): Promise<Bill | null>;
  /** Partial payment entry; pura ho jaye to bill paid + session band. */
  addBillPayment(input: {
    billId: string; amountPaise: number;
    method: import('../domain/types').PaymentMethod; staffId: string | null;
  }): Promise<{ payment: BillPayment; bill: Bill; paidPaise: number; remainingPaise: number; billPaid: boolean } | null>;
  listBillPayments(billId: string): Promise<BillPayment[]>;
  /** Table transfer: session + orders dusri (khali) table par. */
  transferSession(sessionId: string, toTableId: string): Promise<TableSession | null>;
  /** Takeaway/counter order: bina table, token number ke saath. */
  createTakeawayOrder(input: {
    restaurantId: string; orderType: OrderType; items: NewOrderItem[];
    guestName: string | null; guestPhone: string | null;
  }): Promise<{ session: TableSession; order: Order }>;
  /** Open takeaway/counter sessions (floor par alag list). */
  listOpenTakeawaySessions(restaurantId: string): Promise<TableSession[]>;
  createGuestCall(input: {
    restaurantId: string; tableId: string; tableLabel: string;
    sessionId: string | null; type: GuestCallType;
  }): Promise<GuestCall>;
  listOpenGuestCalls(restaurantId: string): Promise<GuestCall[]>;
  completeGuestCall(id: string, staffId: string | null): Promise<GuestCall | null>;
  /** Audit log append-only: sirf add + list, update/delete hai hi nahi. */
  addAuditLog(input: Omit<AuditLogEntry, 'id' | 'createdAt'>): Promise<AuditLogEntry>;
  listAuditLog(restaurantId: string, limit: number): Promise<AuditLogEntry[]>;
  /** Day-close: Z snapshot save; us date ke bill edit lock ho jate hain. */
  createDayClose(input: Omit<DayClose, 'id' | 'createdAt'>): Promise<DayClose>;
  getDayClose(restaurantId: string, date: string): Promise<DayClose | null>;
  listDayCloses(restaurantId: string, limit: number): Promise<DayClose[]>;
  /** Reports/Z ke liye: date range ke saare bill (void/discount samet). */
  listBillsInRange(restaurantId: string, fromDate: string, toDate: string): Promise<Bill[]>;
  listOrdersInRange(restaurantId: string, fromDate: string, toDate: string): Promise<Order[]>;
  listPrintLogsInRange(restaurantId: string, fromDate: string, toDate: string): Promise<PrintLog[]>;
}
