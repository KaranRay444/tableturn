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
export type BillStatus = 'unpaid' | 'paid' | 'void';
export type DietType = 'veg' | 'nonveg' | 'egg';
export type OrderType = 'dinein' | 'takeaway' | 'counter';
export type GuestCallType = 'waiter' | 'water' | 'bill';
/**
 * Dubara-order algorithm (Karan, 29 Dec 2026): table par pehle se order
 * chal raha ho aur dusra device order kare to table completely block
 * nahi hoti. Malik mode chunta hai:
 *  - 'confirm' (default): customer waiting screen par rehta hai, staff
 *    ko live request jaati hai — Allow par order session me judta hai,
 *    Reject par order banta hi nahi.
 *  - 'strict': purana block (dusra device order nahi kar sakta).
 *  - 'open': koi bhi device seedha order kar sakta hai.
 * Table PIN iske upar optional hai — sahi PIN = seedha join.
 */
export type SessionConfirmMode = 'confirm' | 'strict' | 'open';
export type PendingOrderStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface MenuVariant { id: string; name: string; pricePaise: number; }
export interface MenuAddon { id: string; name: string; pricePaise: number; required?: boolean; }
/** How a bill was settled. 'online' = Razorpay webhook; others staff-confirmed. */
export type PaymentMethod = 'upi' | 'cash' | 'card' | 'online';
export type SubscriptionStatus = 'trial' | 'active' | 'expired' | 'paused';
/**
 * Direct-UPI manual verification (Karan, 29 Dec 2026): the guest claims
 * "payment ho gaya" (optionally with the 12-digit UTR), staff check their
 * own UPI app/bank and confirm or reject. 'none' = no live claim.
 */
export type PaymentClaimStatus = 'none' | 'pending' | 'rejected';
export type PaymentRejectReason = 'not_received' | 'wrong_amount';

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
  /** Dubara-order mode: confirm (default) / strict block / open. */
  sessionConfirmMode: SessionConfirmMode;
  /** Owner switch: disabled restaurants cannot take guest orders or staff logins. */
  isActive: boolean;
  /** Manual plan label set by the owner (trial/active/paused…), no gateway. */
  planStatus: string;
  /**
   * Payment settings, edited by the restaurant admin (role 'admin') from
   * their own login — Karan, 29 Dec 2026. upiId null = no UPI QR is ever
   * shown to guests (never a fake QR). accept* toggles decide which
   * methods the customer bill screen offers.
   */
  upiId: string | null;
  acceptUpi: boolean;
  acceptCash: boolean;
  acceptCard: boolean;
  /**
   * Monthly subscription (Karan, 29 Dec 2026): owner-managed, pricing TBD
   * by Karan — amount unset (null) = free/trial for now. Expiry only shows
   * a warning; it never hard-blocks the restaurant (rules decided later).
   */
  subscriptionAmountPaise: number | null;
  subscriptionStatus: SubscriptionStatus;
  /** YYYY-MM-DD (IST business dates). */
  subscriptionStartDate: string | null;
  subscriptionRenewalDate: string | null;
  subscriptionLastPaidDate: string | null;
  /** Free-text note e.g. "UPI", "cash", txn ref — owner records manually. */
  subscriptionLastPaidMethod: string | null;
  /**
   * SMS auto-verification (Karan, 29 Dec 2026): secret token for the
   * per-restaurant bank-SMS webhook. Admin-only visibility; null until
   * the admin opens the setting (generated then). Never sent to staff.
   */
  /**
   * Open/closed switch (Batch A, 29 Dec 2026): admin toggles it for the
   * day (holiday, kitchen band, private event). Closed = guest QR shows
   * a friendly closed message and no new order/session starts, but an
   * existing session can still bill, pay and see its receipt, and staff
   * keep working existing tables. Different from isActive (owner kill
   * switch): closing never blocks staff login.
   */
  isOpen: boolean;
  /** Optional timing text shown to guests, e.g. "11 AM – 11 PM". */
  openingHoursNote: string | null;
  /**
   * Branding (Settings, 29 Dec 2026): admin-set logo (small data:image URL
   * compressed in the browser, or https URL), custom receipt footer line
   * and GSTIN printed on the receipt. All null = defaults (initial avatar,
   * "HAVE A NICE DAY!", no GSTIN line). Exposed to guests (public info).
   */
  logoUrl: string | null;
  receiptFooter: string | null;
  gstin: string | null;
  smsWebhookToken: string | null;
  /** Printing + order-limit settings (malik/admin, 29 Dec 2026). */
  printPaperSize: '58' | '80' | 'a4';
  printAutoBill: boolean;
  printAutoKot: boolean;
  printCopies: number;
  receiptHeader: string | null;
  printShowLogo: boolean;
  printShowGstin: boolean;
  printShowTableOrder: boolean;
  printDuplicateWatermark: boolean;
  maxBillPrints: number;
  maxQtyPerItem: number;
  maxItemsPerOrder: number;
  maxQtyPerOrder: number;
  maxActiveOrdersPerTable: number;
  minOrderAmountPaise: number | null;
  lastSmsAt: Date | null;
  /** Human status of the last forwarded SMS, e.g. auto-matched/evidence. */
  lastSmsStatus: string | null;
  /** P0 (29 Dec 2026): FSSAI licence printed on GST bill. */
  fssai: string | null;
  /** Takeaway/counter packaging charge per order (paise), malik setting. */
  packagingChargePaise: number;
  /** Round bill total to nearest rupee (line shown on bill). Default off. */
  roundOffEnabled: boolean;
  /** Staff discount limit % bina malik PIN ke. Usse upar malik PIN. */
  discountStaffLimitPercent: number;
  /**
   * Service charge (CCPA rule): default OFF. Malik enable kare to bhi
   * charge sirf tab lagta hai jab guest khud choose kare — auto kabhi nahi.
   */
  serviceChargeEnabled: boolean;
  /** Gap-free bill number counter (internal, kabhi reuse nahi). */
  nextBillSeq: number;
  /** Takeaway token counter per IST date (internal). */
  tokenSeqDate: string | null;
  tokenSeq: number;
  createdAt: Date;
}

/** One forwarded bank credit SMS, parsed + redacted (evidence trail). */
export interface PaymentSmsEvidence {
  id: string;
  restaurantId: string;
  sender: string;
  amountPaise: number;
  utr: string | null;
  bank: string | null;
  /** SHA-256 of sender+body — duplicate forwards are dropped by this. */
  bodyHash: string;
  redactedBody: string;
  status: 'auto_matched' | 'evidence' | 'duplicate';
  matchedBillId: string | null;
  receivedAt: Date;
}

/** Ek print ka log — bill ya KOT, reprint reason ke saath (29 Dec 2026). */
export interface PrintLog {
  id: string;
  restaurantId: string;
  kind: 'bill' | 'kot';
  refId: string;
  printNumber: number;
  reason: string | null;
  printedByStaffId: string | null;
  printedByEmail: string | null;
  override: boolean;
  createdAt: Date;
}

/** One hissa of a split bill (2 hisse, staff-collected). Bill paid jab dono hisse paid. */
export interface BillSplit {
  id: string;
  billId: string;
  restaurantId: string;
  label: string;
  amountPaise: number;
  status: 'pending' | 'paid';
  method: PaymentMethod | null;
  paidAt: Date | null;
  collectedByStaffId: string | null;
  createdAt: Date;
}

export interface DiningTable {
  id: string;
  restaurantId: string;
  label: string;
  qrToken: string;
  /** Kitne log baith sakte hain (malik setting, optional). */
  capacity: number | null;
  /** Section/area, jaise "AC", "Baher", "Family" (optional). */
  section: string | null;
  /** Band table par guest order nahi hoga (malik toggle). */
  isActive: boolean;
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
  /** Veg / non-veg / egg mark (isVeg purana field sync rehta hai). */
  dietType: DietType;
  /** Half/full jaise variants — khali = sirf base price. */
  variants: MenuVariant[];
  /** Extra cheese/butter jaise add-ons. */
  addons: MenuAddon[];
  createdAt: Date;
}

export interface StaffUser {
  id: string;
  restaurantId: string;
  email: string;
  passwordHash: string;
  role: StaffRole;
  /** Display name (PIN login screen par). Null = email se banta hai. */
  displayName: string | null;
  /** 4-digit staff PIN ka scrypt hash (fast switch + malik approval). */
  pinHash: string | null;
  createdAt: Date;
}

export interface TableSession {
  id: string;
  restaurantId: string;
  /** Null = takeaway/counter session (koi table nahi, token number hai). */
  tableId: string | null;
  orderType: OrderType;
  /** Takeaway/counter token number (din ka sequence). */
  tokenNumber: number | null;
  guestName: string | null;
  guestPhone: string | null;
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
  /** Chuna hua variant naam snapshot (Half/Full). */
  variantName: string | null;
  /** Chune hue add-ons snapshot — pricePaise me inka paisa shamil hai. */
  addons: Array<{ name: string; pricePaise: number }>;
}

export interface Order {
  id: string;
  restaurantId: string;
  sessionId: string;
  tableId: string | null;
  orderType: OrderType;
  tokenNumber: number | null;
  status: OrderStatus;
  items: OrderItem[];
  /** First order of a table session — kitchen verifies the table before Accept. */
  isFirstInSession: boolean;
  /** Guest-generated idempotency key; a retry/double-tap returns this order. */
  clientOrderId: string | null;
  /** Why staff cancelled (Karan, 29 Dec 2026) — required on staff cancel. */
  cancelReason: string | null;
  /** Staff email/id who cancelled; 'session-closed' for kick/close. */
  cancelledBy: string | null;
  cancelledAt: Date | null;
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
  paymentMethod: PaymentMethod | null;
  /** Manual UPI verification audit trail (see PaymentClaimStatus). */
  paymentClaimStatus: PaymentClaimStatus;
  claimedMethod: 'upi' | null;
  claimedAt: Date | null;
  /** 12-digit UPI reference (UTR) the guest entered / staff verified. */
  paymentUtr: string | null;
  verifiedAt: Date | null;
  /** Staff user id who confirmed receipt. Never an email. */
  verifiedByStaffId: string | null;
  paymentRejectedCount: number;
  lastPaymentRejectReason: PaymentRejectReason | null;
  /** Gap-free bill number, jaise "B-000123". Cancel/void par bhi rehta hai. */
  billNumber: string | null;
  /** Discount (GST se pehle kata). Reason + kisne + approve kisne. */
  discountPaise: number;
  discountReason: string | null;
  discountByStaffId: string | null;
  discountApprovedByStaffId: string | null;
  /** Guest ke khud choose kiya service charge/tip (auto kabhi nahi). */
  serviceChargePaise: number;
  /** Takeaway packaging charge line. */
  packagingPaise: number;
  /** Round-off line (-49..+50 paise). */
  roundOffPaise: number;
  /** NC (no-charge / complimentary) bill — malik PIN se. */
  isNc: boolean;
  /** Void/cancel bill: delete kabhi nahi, sirf void status + reason. */
  voidReason: string | null;
  voidByStaffId: string | null;
  voidAt: Date | null;
  refundMethod: PaymentMethod | null;
  createdAt: Date;
  paidAt: Date | null;
}

/** Partial payment entry: aadha cash, baaki UPI — har entry alag record. */
export interface BillPayment {
  id: string;
  billId: string;
  restaurantId: string;
  amountPaise: number;
  method: PaymentMethod;
  collectedByStaffId: string | null;
  createdAt: Date;
}

/** Guest quick-call: waiter / paani / bill. Staff board par open list. */
export interface GuestCall {
  id: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string;
  sessionId: string | null;
  type: GuestCallType;
  status: 'open' | 'done';
  createdAt: Date;
  doneAt: Date | null;
  doneByStaffId: string | null;
}

/** Append-only audit log — kisne kya kiya, edit/delete API hai hi nahi. */
export interface AuditLogEntry {
  id: string;
  restaurantId: string;
  actorStaffId: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string | null;
  reason: string | null;
  createdAt: Date;
}

/** Day-close Z report snapshot + din lock. */
export interface DayClose {
  id: string;
  restaurantId: string;
  date: string;
  expectedCashPaise: number;
  countedCashPaise: number;
  variancePaise: number;
  summary: Record<string, unknown>;
  exceptions: Array<Record<string, unknown>>;
  closedByStaffId: string | null;
  closedByEmail: string | null;
  createdAt: Date;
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
  upiBills: number;
  upiPaise: number;
  cardBills: number;
  cardPaise: number;
  avgBillPaise: number;
  /** Every item sold that day (non-cancelled orders), best sellers first. */
  items: Array<{ name: string; quantity: number; revenuePaise: number }>;
  topItems: Array<{ name: string; quantity: number; revenuePaise: number }>;
  /** 24 buckets by IST hour: orders placed + revenue collected in that hour. */
  hourly: Array<{ hour: number; orders: number; revenuePaise: number }>;
  /** Cancelled orders that day with reason (Karan, 29 Dec 2026). */
  cancelledOrders: Array<{
    id: string;
    tableId: string | null;
    reason: string | null;
    cancelledBy: string | null;
    cancelledAt: Date | null;
    itemsLabel: string;
    totalPaise: number;
  }>;
  /** Bill/KOT reprints that day (2nd print onwards) + reasons. */
  reprints: {
    count: number;
    billCount: number;
    kotCount: number;
    reasons: Array<{ reason: string; count: number }>;
  };
}

/** Pending order ke item snapshot (price request time par server menu se). */
export interface PendingOrderItem {
  menuItemId: string;
  name: string;
  pricePaise: number;
  quantity: number;
  note: string | null;
  variantName: string | null;
  addons: Array<{ name: string; pricePaise: number }>;
}

/**
 * Staff-confirmation pending order (dubara-order algorithm).
 * Ek table par ek hi active request (pending ya approved-hold).
 * reason 'occupied' = dusra device; 'bill_pending' = bill ban chuka hai,
 * order purana bill clear hone tak hold rahega.
 * status 'approved' + orderId null = staff ne allow kar diya, bill clear
 * hote hi order banega (approved-hold).
 */
export interface PendingOrderRequest {
  id: string;
  restaurantId: string;
  tableId: string;
  tableLabel: string;
  sessionId: string | null;
  /** Internal device hash — clients ko kabhi nahi jaata. */
  deviceTokenHash: string;
  items: PendingOrderItem[];
  totalPaise: number;
  status: PendingOrderStatus;
  reason: 'occupied' | 'bill_pending';
  clientOrderId: string | null;
  orderId: string | null;
  decidedByStaffId: string | null;
  decidedAt: Date | null;
  reminderCount: number;
  lastRemindedAt: Date | null;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
