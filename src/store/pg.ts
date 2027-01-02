import { randomBytes } from 'crypto';
import { readFileSync } from 'fs';
import { join } from 'path';
import { Pool, type PoolClient } from 'pg';
import { computeAdjustedBill, computeBill } from '../domain/billing';
import { istDateString } from '../domain/daySummary';
import { computeDaySummary, istDayRange } from '../domain/daySummary';
import { KITCHEN_QUEUE_STATUSES } from '../domain/orderState';
import { decideGuestAccess, generatePin, hashDeviceToken } from '../domain/sessionAccess';
import type {
  AuditLogEntry,
  Bill,
  BillPayment,
  BillSplit,
  DayClose,
  GuestCall,
  PrintLog,
  DaySummary,
  DiningTable,
  MenuItem,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentRejectReason,
  PaymentSmsEvidence,
  PendingOrderRequest,
  Restaurant,
  StaffRole,
  StaffUser,
  TableSession,
} from '../domain/types';
import type { BillPatch, GuestOrderContext, MenuItemInput, NewOrderItem, PlaceGuestOrderResult, RestaurantPatch, Store } from './store';

function codedError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Row = Record<string, any>;

const toRestaurant = (r: Row): Restaurant => ({
  id: r.id,
  name: r.name,
  gstRateBps: r.gst_rate_bps,
  pinModeEnabled: r.pin_mode_enabled ?? false,
  sessionConfirmMode: r.session_confirm_mode ?? 'confirm',
  isActive: r.is_active ?? true,
  planStatus: r.plan_status ?? 'trial',
  upiId: r.upi_id ?? null,
  acceptUpi: r.accept_upi ?? false,
  acceptCash: r.accept_cash ?? true,
  acceptCard: r.accept_card ?? true,
  subscriptionAmountPaise: r.subscription_amount_paise ?? null,
  subscriptionStatus: r.subscription_status ?? 'trial',
  subscriptionStartDate: r.subscription_start_date
    ? String(r.subscription_start_date).slice(0, 10)
    : null,
  subscriptionRenewalDate: r.subscription_renewal_date
    ? String(r.subscription_renewal_date).slice(0, 10)
    : null,
  subscriptionLastPaidDate: r.subscription_last_paid_date
    ? String(r.subscription_last_paid_date).slice(0, 10)
    : null,
  subscriptionLastPaidMethod: r.subscription_last_paid_method ?? null,
  isOpen: r.is_open ?? true,
  openingHoursNote: r.opening_hours_note ?? null,
  logoUrl: r.logo_url ?? null,
  receiptFooter: r.receipt_footer ?? null,
  gstin: r.gstin ?? null,
  smsWebhookToken: r.sms_webhook_token ?? null,
  printPaperSize: r.print_paper_size ?? '80',
  printAutoBill: r.print_auto_bill ?? false,
  printAutoKot: r.print_auto_kot ?? false,
  printCopies: r.print_copies ?? 1,
  receiptHeader: r.receipt_header ?? null,
  printShowLogo: r.print_show_logo ?? true,
  printShowGstin: r.print_show_gstin ?? true,
  printShowTableOrder: r.print_show_table_order ?? true,
  printDuplicateWatermark: r.print_duplicate_watermark ?? true,
  maxBillPrints: r.max_bill_prints ?? 3,
  maxQtyPerItem: r.max_qty_per_item ?? 20,
  maxItemsPerOrder: r.max_items_per_order ?? 20,
  maxQtyPerOrder: r.max_qty_per_order ?? 60,
  maxActiveOrdersPerTable: r.max_active_orders_per_table ?? 10,
  minOrderAmountPaise: r.min_order_amount_paise ?? null,

  fssai: r.fssai ?? null,
  packagingChargePaise: r.packaging_charge_paise ?? 0,
  roundOffEnabled: r.round_off_enabled ?? false,
  discountStaffLimitPercent: r.discount_staff_limit_percent ?? 10,
  serviceChargeEnabled: r.service_charge_enabled ?? false,
  nextBillSeq: r.next_bill_seq ?? 1,
  tokenSeqDate: r.token_seq_date ?? null,
  tokenSeq: r.token_seq ?? 0,
  lastSmsAt: r.last_sms_at ? new Date(r.last_sms_at) : null,
  lastSmsStatus: r.last_sms_status ?? null,
  createdAt: new Date(r.created_at),
});

const toSmsEvidence = (r: Row): PaymentSmsEvidence => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  sender: r.sender ?? '',
  amountPaise: r.amount_paise,
  utr: r.utr ?? null,
  bank: r.bank ?? null,
  bodyHash: r.body_hash,
  redactedBody: r.redacted_body ?? '',
  status: r.status ?? 'evidence',
  matchedBillId: r.matched_bill_id ?? null,
  receivedAt: new Date(r.received_at),
});

const toTable = (r: Row): DiningTable => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  label: r.label,
  qrToken: r.qr_token,
  capacity: r.capacity ?? null,
  section: r.section ?? null,
  isActive: r.is_active ?? true,
  createdAt: new Date(r.created_at),
});

const toPendingRequest = (r: Row): PendingOrderRequest => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  tableId: r.table_id,
  tableLabel: r.table_label ?? '',
  sessionId: r.session_id ?? null,
  deviceTokenHash: r.device_token_hash,
  items: Array.isArray(r.items) ? r.items : [],
  totalPaise: r.total_paise ?? 0,
  status: r.status,
  reason: r.reason ?? 'occupied',
  clientOrderId: r.client_order_id ?? null,
  orderId: r.order_id ?? null,
  decidedByStaffId: r.decided_by_staff_id ?? null,
  decidedAt: r.decided_at ? new Date(r.decided_at) : null,
  reminderCount: r.reminder_count ?? 0,
  lastRemindedAt: r.last_reminded_at ? new Date(r.last_reminded_at) : null,
  expiresAt: new Date(r.expires_at),
  createdAt: new Date(r.created_at),
  updatedAt: new Date(r.updated_at),
});

const toMenuItem = (r: Row): MenuItem => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  name: r.name,
  description: r.description,
  pricePaise: r.price_paise,
  category: r.category,
  isAvailable: r.is_available,
  isVeg: r.is_veg ?? true,
  spiceLevel: r.spice_level ?? null,
  prepMinutes: r.prep_minutes ?? null,
  imageUrl: r.image_url ?? null,
  dietType: r.diet_type ?? (r.is_veg === false ? 'nonveg' : 'veg'),
  variants: Array.isArray(r.variants) ? r.variants : [],
  addons: Array.isArray(r.addons) ? r.addons : [],
  createdAt: new Date(r.created_at),
});

const toStaff = (r: Row): StaffUser => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  email: r.email,
  passwordHash: r.password_hash,
  role: r.role,
  displayName: r.display_name ?? null,
  pinHash: r.pin_hash ?? null,
  createdAt: new Date(r.created_at),
});

const toSession = (r: Row): TableSession => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  tableId: r.table_id ?? null,
  orderType: r.order_type ?? 'dinein',
  tokenNumber: r.token_number ?? null,
  guestName: r.guest_name ?? null,
  guestPhone: r.guest_phone ?? null,
  status: r.status,
  openedAt: new Date(r.opened_at),
  closedAt: r.closed_at ? new Date(r.closed_at) : null,
  deviceTokenHashes: r.device_token_hashes ?? [],
  pendingDeviceTokenHashes: r.pending_device_token_hashes ?? [],
  joinWindowUntil: r.join_window_until ? new Date(r.join_window_until) : null,
  pin: r.pin ?? null,
});

const toBill = (r: Row): Bill => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  sessionId: r.session_id,
  subtotalPaise: r.subtotal_paise,
  cgstPaise: r.cgst_paise,
  sgstPaise: r.sgst_paise,
  totalPaise: r.total_paise,
  status: r.status,
  razorpayOrderId: r.razorpay_order_id,
  razorpayPaymentId: r.razorpay_payment_id,
  paymentMethod: r.payment_method,
  paymentClaimStatus: r.payment_claim_status ?? 'none',
  claimedMethod: r.claimed_method ?? null,
  claimedAt: r.claimed_at ? new Date(r.claimed_at) : null,
  paymentUtr: r.payment_utr ?? null,
  verifiedAt: r.verified_at ? new Date(r.verified_at) : null,
  verifiedByStaffId: r.verified_by_staff_id ?? null,
  paymentRejectedCount: r.payment_rejected_count ?? 0,
  lastPaymentRejectReason: r.last_payment_reject_reason ?? null,
  billNumber: r.bill_number ?? null,
  discountPaise: r.discount_paise ?? 0,
  discountReason: r.discount_reason ?? null,
  discountByStaffId: r.discount_by_staff_id ?? null,
  discountApprovedByStaffId: r.discount_approved_by_staff_id ?? null,
  serviceChargePaise: r.service_charge_paise ?? 0,
  packagingPaise: r.packaging_paise ?? 0,
  roundOffPaise: r.round_off_paise ?? 0,
  isNc: r.is_nc ?? false,
  voidReason: r.void_reason ?? null,
  voidByStaffId: r.void_by_staff_id ?? null,
  voidAt: r.void_at ? new Date(r.void_at) : null,
  refundMethod: r.refund_method ?? null,
  createdAt: new Date(r.created_at),
  paidAt: r.paid_at ? new Date(r.paid_at) : null,
});

const toBillSplit = (r: Row): BillSplit => ({
  id: r.id,
  billId: r.bill_id,
  restaurantId: r.restaurant_id,
  label: r.label,
  amountPaise: r.amount_paise,
  status: r.status,
  method: r.method ?? null,
  paidAt: r.paid_at ? new Date(r.paid_at) : null,
  collectedByStaffId: r.collected_by_staff_id ?? null,
  createdAt: new Date(r.created_at),
});

const toPrintLog = (r: Row): PrintLog => ({
  id: r.id,
  restaurantId: r.restaurant_id,
  kind: r.kind,
  refId: r.ref_id,
  printNumber: r.print_number,
  reason: r.reason ?? null,
  printedByStaffId: r.printed_by_staff_id ?? null,
  printedByEmail: r.printed_by_email ?? null,
  override: r.override ?? false,
  createdAt: new Date(r.created_at),
});

const toBillPayment = (r: Row): BillPayment => ({
  id: r.id, billId: r.bill_id, restaurantId: r.restaurant_id,
  amountPaise: r.amount_paise, method: r.method,
  collectedByStaffId: r.collected_by_staff_id ?? null,
  createdAt: new Date(r.created_at),
});

const toGuestCall = (r: Row): GuestCall => ({
  id: r.id, restaurantId: r.restaurant_id, tableId: r.table_id,
  tableLabel: r.table_label ?? '', sessionId: r.session_id ?? null,
  type: r.type, status: r.status,
  createdAt: new Date(r.created_at),
  doneAt: r.done_at ? new Date(r.done_at) : null,
  doneByStaffId: r.done_by_staff_id ?? null,
});

const toAuditLog = (r: Row): AuditLogEntry => ({
  id: r.id, restaurantId: r.restaurant_id,
  actorStaffId: r.actor_staff_id ?? null, actorEmail: r.actor_email ?? null,
  actorRole: r.actor_role ?? null, action: r.action,
  entityType: r.entity_type, entityId: r.entity_id ?? null,
  details: r.details ?? null, reason: r.reason ?? null,
  createdAt: new Date(r.created_at),
});

const toDayClose = (r: Row): DayClose => ({
  id: r.id, restaurantId: r.restaurant_id, date: r.date,
  expectedCashPaise: r.expected_cash_paise,
  countedCashPaise: r.counted_cash_paise,
  variancePaise: r.variance_paise,
  summary: r.summary ?? {}, exceptions: Array.isArray(r.exceptions) ? r.exceptions : [],
  closedByStaffId: r.closed_by_staff_id ?? null,
  closedByEmail: r.closed_by_email ?? null,
  createdAt: new Date(r.created_at),
});

export class PgStore implements Store {
  private pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('localhost') ? undefined : { rejectUnauthorized: false },
    });
  }

  async init(): Promise<void> {
    const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf8');
    await this.pool.query(schema);
  }

  async close(): Promise<void> {
    await this.pool.end();
  }

  private async one<T>(sql: string, params: unknown[], map: (r: Row) => T): Promise<T | null> {
    const { rows } = await this.pool.query(sql, params as any[]);
    return rows.length ? map(rows[0]) : null;
  }

  private async many<T>(sql: string, params: unknown[], map: (r: Row) => T): Promise<T[]> {
    const { rows } = await this.pool.query(sql, params as any[]);
    return rows.map(map);
  }

  async createRestaurant(name: string, gstRateBps: number, planStatus = 'trial'): Promise<Restaurant> {
    const row = await this.one(
      'INSERT INTO restaurants (name, gst_rate_bps, plan_status) VALUES ($1, $2, $3) RETURNING *',
      [name, gstRateBps, planStatus],
      toRestaurant,
    );
    return row!;
  }

  async listRestaurants(): Promise<Restaurant[]> {
    return this.many('SELECT * FROM restaurants ORDER BY created_at', [], toRestaurant);
  }

  async updateRestaurant(id: string, patch: RestaurantPatch): Promise<Restaurant | null> {
    const columns: Record<string, string> = {
      name: 'name',
      gstRateBps: 'gst_rate_bps',
      isActive: 'is_active',
      planStatus: 'plan_status',
      upiId: 'upi_id',
      acceptUpi: 'accept_upi',
      acceptCash: 'accept_cash',
      acceptCard: 'accept_card',
      subscriptionAmountPaise: 'subscription_amount_paise',
      subscriptionStatus: 'subscription_status',
      subscriptionStartDate: 'subscription_start_date',
      subscriptionRenewalDate: 'subscription_renewal_date',
      subscriptionLastPaidDate: 'subscription_last_paid_date',
      subscriptionLastPaidMethod: 'subscription_last_paid_method',
      isOpen: 'is_open',
      openingHoursNote: 'opening_hours_note',
      logoUrl: 'logo_url',
      receiptFooter: 'receipt_footer',
      gstin: 'gstin',
      smsWebhookToken: 'sms_webhook_token',
      printPaperSize: 'print_paper_size',
      printAutoBill: 'print_auto_bill',
      printAutoKot: 'print_auto_kot',
      printCopies: 'print_copies',
      receiptHeader: 'receipt_header',
      printShowLogo: 'print_show_logo',
      printShowGstin: 'print_show_gstin',
      printShowTableOrder: 'print_show_table_order',
      printDuplicateWatermark: 'print_duplicate_watermark',
      maxBillPrints: 'max_bill_prints',
      maxQtyPerItem: 'max_qty_per_item',
      maxItemsPerOrder: 'max_items_per_order',
      maxQtyPerOrder: 'max_qty_per_order',
      maxActiveOrdersPerTable: 'max_active_orders_per_table',
      minOrderAmountPaise: 'min_order_amount_paise',
      fssai: 'fssai',
      packagingChargePaise: 'packaging_charge_paise',
      roundOffEnabled: 'round_off_enabled',
      discountStaffLimitPercent: 'discount_staff_limit_percent',
      serviceChargeEnabled: 'service_charge_enabled',
      sessionConfirmMode: 'session_confirm_mode',

      lastSmsAt: 'last_sms_at',
      lastSmsStatus: 'last_sms_status',
    };
    const sets: string[] = [];
    const values: unknown[] = [id];
    for (const [field, column] of Object.entries(columns)) {
      if (field in patch) {
        values.push((patch as Record<string, unknown>)[field]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (!sets.length) return this.getRestaurant(id);
    return this.one(
      `UPDATE restaurants SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      values,
      toRestaurant,
    );
  }

  async getRestaurant(id: string): Promise<Restaurant | null> {
    return this.one('SELECT * FROM restaurants WHERE id = $1', [id], toRestaurant);
  }

  async setPinModeEnabled(restaurantId: string, enabled: boolean): Promise<Restaurant | null> {
    return this.one(
      'UPDATE restaurants SET pin_mode_enabled = $2 WHERE id = $1 RETURNING *',
      [restaurantId, enabled],
      toRestaurant,
    );
  }

  async createTable(
    restaurantId: string, label: string,
    opts?: { capacity?: number | null; section?: string | null },
  ): Promise<DiningTable> {
    const row = await this.one(
      `INSERT INTO dining_tables (restaurant_id, label, qr_token, capacity, section)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [restaurantId, label, randomBytes(16).toString('hex'),
       opts?.capacity ?? null, opts?.section ?? null],
      toTable,
    );
    return row!;
  }

  async updateTable(
    id: string,
    patch: { label?: string; capacity?: number | null; section?: string | null; isActive?: boolean },
  ): Promise<DiningTable | null> {
    const columns: Record<string, string> = {
      label: 'label', capacity: 'capacity', section: 'section', isActive: 'is_active',
    };
    const sets: string[] = [];
    const values: unknown[] = [id];
    for (const [field, column] of Object.entries(columns)) {
      if (field in patch) {
        values.push((patch as Record<string, unknown>)[field]);
        sets.push(`${column} = $${values.length}`);
      }
    }
    if (!sets.length) {
      return this.one('SELECT * FROM dining_tables WHERE id = $1', [id], toTable);
    }
    return this.one(
      `UPDATE dining_tables SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      values, toTable,
    );
  }

  async listTables(restaurantId: string): Promise<DiningTable[]> {
    return this.many(
      'SELECT * FROM dining_tables WHERE restaurant_id = $1 ORDER BY label',
      [restaurantId],
      toTable,
    );
  }

  async getTableByQrToken(qrToken: string): Promise<DiningTable | null> {
    return this.one('SELECT * FROM dining_tables WHERE qr_token = $1', [qrToken], toTable);
  }

  async rotateQrToken(tableId: string): Promise<DiningTable | null> {
    return this.one(
      'UPDATE dining_tables SET qr_token = $2 WHERE id = $1 RETURNING *',
      [tableId, randomBytes(16).toString('hex')],
      toTable,
    );
  }

  async createMenuItem(restaurantId: string, input: MenuItemInput): Promise<MenuItem> {
    const row = await this.one(
      `INSERT INTO menu_items
         (restaurant_id, name, description, price_paise, category, is_veg, spice_level, prep_minutes, image_url, diet_type, variants, addons)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb) RETURNING *`,
      [
        restaurantId,
        input.name,
        input.description,
        input.pricePaise,
        input.category,
        input.isVeg ?? true,
        input.spiceLevel ?? null,
        input.prepMinutes ?? null,
        input.imageUrl ?? null,
        input.dietType ?? (input.isVeg === false ? 'nonveg' : 'veg'),
        JSON.stringify(input.variants ?? []),
        JSON.stringify(input.addons ?? []),
      ],
      toMenuItem,
    );
    return row!;
  }

  async updateMenuItem(id: string, patch: Partial<MenuItemInput>): Promise<MenuItem | null> {
    const columns: Record<string, string> = {
      name: 'name',
      description: 'description',
      pricePaise: 'price_paise',
      category: 'category',
      isVeg: 'is_veg',
      spiceLevel: 'spice_level',
      prepMinutes: 'prep_minutes',
      imageUrl: 'image_url',
      dietType: 'diet_type',
      variants: 'variants',
      addons: 'addons',
    };
    const sets: string[] = [];
    const values: unknown[] = [id];
    for (const [field, column] of Object.entries(columns)) {
      if (field in patch) {
        const raw = (patch as Record<string, unknown>)[field];
        const isJson = field === 'variants' || field === 'addons';
        values.push(isJson ? JSON.stringify(raw ?? []) : raw);
        sets.push(`${column} = $${values.length}${isJson ? '::jsonb' : ''}`);
      }
    }
    if (patch.dietType && !('isVeg' in patch)) {
      values.push(patch.dietType === 'veg');
      sets.push(`is_veg = $${values.length}`);
    }
    if (!sets.length) return this.getMenuItem(id);
    return this.one(
      `UPDATE menu_items SET ${sets.join(', ')} WHERE id = $1 RETURNING *`,
      values,
      toMenuItem,
    );
  }

  async listMenu(restaurantId: string): Promise<MenuItem[]> {
    return this.many(
      'SELECT * FROM menu_items WHERE restaurant_id = $1 ORDER BY category, name',
      [restaurantId],
      toMenuItem,
    );
  }

  async getMenuItem(id: string): Promise<MenuItem | null> {
    return this.one('SELECT * FROM menu_items WHERE id = $1', [id], toMenuItem);
  }

  async setMenuItemAvailability(id: string, isAvailable: boolean): Promise<MenuItem | null> {
    return this.one(
      'UPDATE menu_items SET is_available = $2 WHERE id = $1 RETURNING *',
      [id, isAvailable],
      toMenuItem,
    );
  }

  async createStaff(
    restaurantId: string,
    email: string,
    passwordHash: string,
    role: StaffRole,
  ): Promise<StaffUser> {
    const row = await this.one(
      `INSERT INTO staff_users (restaurant_id, email, password_hash, role)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [restaurantId, email.toLowerCase(), passwordHash, role],
      toStaff,
    );
    return row!;
  }

  async getStaffByEmail(email: string): Promise<StaffUser | null> {
    return this.one('SELECT * FROM staff_users WHERE email = $1', [email.toLowerCase()], toStaff);
  }

  async listStaff(restaurantId: string): Promise<StaffUser[]> {
    return this.many(
      'SELECT * FROM staff_users WHERE restaurant_id = $1 ORDER BY created_at',
      [restaurantId],
      toStaff,
    );
  }

  async updateStaffPassword(id: string, passwordHash: string): Promise<StaffUser | null> {
    return this.one(
      'UPDATE staff_users SET password_hash = $2 WHERE id = $1 RETURNING *',
      [id, passwordHash],
      toStaff,
    );
  }

  async getStaffById(id: string): Promise<StaffUser | null> {
    return this.one('SELECT * FROM staff_users WHERE id = $1', [id], toStaff);
  }

  async updateStaffPin(id: string, pinHash: string | null, displayName?: string | null) {
    if (displayName !== undefined) {
      return this.one(
        'UPDATE staff_users SET pin_hash = $2, display_name = $3 WHERE id = $1 RETURNING *',
        [id, pinHash, displayName], toStaff);
    }
    return this.one(
      'UPDATE staff_users SET pin_hash = $2 WHERE id = $1 RETURNING *',
      [id, pinHash], toStaff);
  }

  async deleteStaff(id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('DELETE FROM staff_users WHERE id = $1', [id]);
    return (rowCount ?? 0) > 0;
  }

  async getOpenSession(tableId: string): Promise<TableSession | null> {
    return this.one(
      "SELECT * FROM table_sessions WHERE table_id = $1 AND status <> 'closed'",
      [tableId],
      toSession,
    );
  }

  async getSession(id: string): Promise<TableSession | null> {
    return this.one('SELECT * FROM table_sessions WHERE id = $1', [id], toSession);
  }

  async listOpenSessions(restaurantId: string): Promise<TableSession[]> {
    return this.many(
      "SELECT * FROM table_sessions WHERE restaurant_id = $1 AND status <> 'closed'",
      [restaurantId],
      toSession,
    );
  }

  private async hydrateOrders(rows: Row[]): Promise<Order[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const { rows: itemRows } = await this.pool.query(
      'SELECT * FROM order_items WHERE order_id = ANY($1::uuid[])',
      [ids],
    );
    const itemsByOrder = new Map<string, OrderItem[]>();
    for (const r of itemRows) {
      const item: OrderItem = {
        id: r.id,
        orderId: r.order_id,
        menuItemId: r.menu_item_id,
        name: r.name,
        pricePaise: r.price_paise,
        quantity: r.quantity,
        note: r.note,
        variantName: r.variant_name ?? null,
        addons: Array.isArray(r.addons) ? r.addons : [],
      };
      const list = itemsByOrder.get(r.order_id) ?? [];
      list.push(item);
      itemsByOrder.set(r.order_id, list);
    }
    return rows.map((r) => ({
      id: r.id,
      restaurantId: r.restaurant_id,
      sessionId: r.session_id,
      tableId: r.table_id ?? null,
      orderType: r.order_type ?? 'dinein',
      tokenNumber: r.token_number ?? null,
      status: r.status,
      items: itemsByOrder.get(r.id) ?? [],
      isFirstInSession: r.is_first_in_session ?? false,
      clientOrderId: r.client_order_id ?? null,
      cancelReason: r.cancel_reason ?? null,
      cancelledBy: r.cancelled_by ?? null,
      cancelledAt: r.cancelled_at ? new Date(r.cancelled_at) : null,
      deviceTokenHash: r.device_token_hash ?? null,
      createdAt: new Date(r.created_at),
      updatedAt: new Date(r.updated_at),
    }));
  }

  async listOrdersBySession(sessionId: string): Promise<Order[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM orders WHERE session_id = $1 ORDER BY created_at',
      [sessionId],
    );
    return this.hydrateOrders(rows);
  }

  async openTableSession(
    table: DiningTable,
  ): Promise<{ session: TableSession; created: boolean }> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM dining_tables WHERE id = $1 FOR UPDATE', [table.id]);
      const existing = await client.query(
        "SELECT * FROM table_sessions WHERE table_id = $1 AND status <> 'closed'",
        [table.id],
      );
      if (existing.rows.length) {
        let session = toSession(existing.rows[0]);
        if (!session.pin) {
          const updated = await client.query(
            'UPDATE table_sessions SET pin = $2 WHERE id = $1 RETURNING *',
            [session.id, generatePin()],
          );
          session = toSession(updated.rows[0]);
        }
        await client.query('COMMIT');
        return { session, created: false };
      }
      const inserted = await client.query(
        'INSERT INTO table_sessions (restaurant_id, table_id, pin) VALUES ($1, $2, $3) RETURNING *',
        [table.restaurantId, table.id, generatePin()],
      );
      await client.query('COMMIT');
      return { session: toSession(inserted.rows[0]), created: true };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async approveDeviceJoin(sessionId: string): Promise<TableSession | null> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        "SELECT * FROM table_sessions WHERE id = $1 AND status <> 'closed' FOR UPDATE",
        [sessionId],
      );
      if (!rows.length) {
        await client.query('ROLLBACK');
        return null;
      }
      const session = toSession(rows[0]);
      let updated;
      if (session.pendingDeviceTokenHashes.length) {
        const allowed = [...new Set([...session.deviceTokenHashes, ...session.pendingDeviceTokenHashes])];
        updated = await client.query(
          `UPDATE table_sessions
           SET device_token_hashes = $2, pending_device_token_hashes = '{}'
           WHERE id = $1 RETURNING *`,
          [sessionId, allowed],
        );
      } else {
        updated = await client.query(
          `UPDATE table_sessions
           SET join_window_until = now() + interval '5 minutes'
           WHERE id = $1 RETURNING *`,
          [sessionId],
        );
      }
      await client.query('COMMIT');
      return toSession(updated.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async rejectDeviceJoin(sessionId: string): Promise<TableSession | null> {
    return this.one(
      `UPDATE table_sessions
       SET pending_device_token_hashes = '{}', join_window_until = NULL
       WHERE id = $1 AND status <> 'closed' RETURNING *`,
      [sessionId],
      toSession,
    );
  }

  async regenerateSessionPin(sessionId: string): Promise<TableSession | null> {
    return this.one(
      "UPDATE table_sessions SET pin = $2 WHERE id = $1 AND status <> 'closed' RETURNING *",
      [sessionId, generatePin()],
      toSession,
    );
  }

  async closeSession(
    sessionId: string,
  ): Promise<{ session: TableSession; cancelledOrderIds: string[] } | null> {
    const client: PoolClient = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        "SELECT * FROM table_sessions WHERE id = $1 AND status <> 'closed' FOR UPDATE",
        [sessionId],
      );
      if (!rows.length) {
        await client.query('ROLLBACK');
        return null;
      }
      const cancelled = await client.query(
        `UPDATE orders SET status = 'cancelled', updated_at = now(),
           cancel_reason = 'Session band kiya gaya (staff)', cancelled_by = 'session-closed',
           cancelled_at = now()
         WHERE session_id = $1 AND status NOT IN ('paid', 'cancelled') RETURNING id`,
        [sessionId],
      );
      // P0: bill delete kabhi nahi — kicked session ka bill VOID hota hai.
      await client.query(
        `UPDATE bills SET status = 'void',
           void_reason = 'Session band kiya gaya (staff)', void_at = now()
         WHERE session_id = $1 AND status = 'unpaid'`,
        [sessionId],
      );
      const updated = await client.query(
        `UPDATE table_sessions
         SET status = 'closed', closed_at = now(),
             pending_device_token_hashes = '{}', join_window_until = NULL
         WHERE id = $1 RETURNING *`,
        [sessionId],
      );
      await client.query('COMMIT');
      return {
        session: toSession(updated.rows[0]),
        cancelledOrderIds: cancelled.rows.map((r) => r.id),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

/* ---- Dubara-order staff confirmation helpers (PG) ---- */
  private async expireStaleRequestsPg(client?: PoolClient): Promise<void> {
    const q = client ?? this.pool;
    await q.query(
      `UPDATE pending_order_requests SET status = 'expired', updated_at = now()
       WHERE status = 'pending' AND expires_at < now()`,
    );
  }

  private async insertOrderPg(
    client: PoolClient,
    table: DiningTable,
    session: TableSession,
    items: NewOrderItem[],
    deviceTokenHash: string | null,
    clientOrderId: string | null,
  ): Promise<string> {
    const prior = await client.query(
      'SELECT count(*)::int AS n FROM orders WHERE session_id = $1',
      [session.id],
    );
    const orderRow = await client.query(
      `INSERT INTO orders
         (restaurant_id, session_id, table_id, is_first_in_session, client_order_id, device_token_hash)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
      [table.restaurantId, session.id, table.id, prior.rows[0].n === 0,
       clientOrderId, deviceTokenHash],
    );
    const orderId = orderRow.rows[0].id as string;
    for (const item of items) {
      await client.query(
        `INSERT INTO order_items (order_id, menu_item_id, name, price_paise, quantity, note, variant_name, addons)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
        [orderId, item.menuItemId, item.name, item.pricePaise, item.quantity, item.note,
         item.variantName ?? null, JSON.stringify(item.addons ?? [])],
      );
    }
    return orderId;
  }

  private async assertItemsAvailablePg(client: PoolClient, items: NewOrderItem[]): Promise<void> {
    for (const item of items) {
      const { rows } = await client.query(
        'SELECT is_available FROM menu_items WHERE id = $1',
        [item.menuItemId],
      );
      if (!rows.length || !rows[0].is_available) {
        throw codedError('ITEM_SOLD_OUT',
          `${item.name} ab sold out hai — guest ko bata kar request reject karo ya item wapas available karo`);
      }
    }
  }

  async placeGuestOrder(
    table: DiningTable,
    items: NewOrderItem[],
    context: GuestOrderContext = {},
  ): Promise<PlaceGuestOrderResult> {
    const client: PoolClient = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      await client.query('SELECT id FROM dining_tables WHERE id = $1 FOR UPDATE', [table.id]);
      const restaurantRow = await client.query(
        'SELECT pin_mode_enabled, session_confirm_mode FROM restaurants WHERE id = $1',
        [table.restaurantId],
      );
      const pinModeEnabled = restaurantRow.rows[0]?.pin_mode_enabled ?? false;
      const mode = restaurantRow.rows[0]?.session_confirm_mode ?? 'confirm';
      const deviceTokenHash = context.deviceToken ? hashDeviceToken(context.deviceToken) : null;
      const existing = await client.query(
        "SELECT * FROM table_sessions WHERE table_id = $1 AND status <> 'closed'",
        [table.id],
      );
      let session: TableSession | null = existing.rows.length
        ? toSession(existing.rows[0])
        : null;
      const decision = decideGuestAccess({
        session,
        pinModeEnabled,
        sessionConfirmMode: mode,
        deviceTokenHash,
        pin: context.pin,
      });

      switch (decision) {
        case 'billed':
          throw codedError('SESSION_BILLED', 'Table bill is pending payment');
        case 'not-open':
          throw codedError('TABLE_NOT_OPEN', 'Staff have not opened this table yet');
        case 'pin-required':
          throw codedError('PIN_REQUIRED', 'Table PIN required');
        case 'pin-invalid':
          throw codedError('PIN_INVALID', 'Wrong table PIN');
        case 'occupied': {
          if (deviceTokenHash && session) {
            await client.query(
              `UPDATE table_sessions
               SET pending_device_token_hashes = (
                 SELECT ARRAY(SELECT DISTINCT unnest(pending_device_token_hashes || $2::text[]))
               )
               WHERE id = $1`,
              [session.id, [deviceTokenHash]],
            );
          }
          await client.query('COMMIT');
          committed = true;
          throw codedError('TABLE_OCCUPIED', 'Table is occupied by another device');
        }
        case 'confirm': {
          if (!session || !deviceTokenHash) {
            throw codedError('TABLE_OCCUPIED', 'Table is occupied by another device');
          }
          await this.expireStaleRequestsPg(client);
          const active = await client.query(
            `SELECT * FROM pending_order_requests
             WHERE table_id = $1
               AND (status = 'pending' OR (status = 'approved' AND order_id IS NULL))
             FOR UPDATE`,
            [table.id],
          );
          if (active.rows.length) {
            const req = toPendingRequest(active.rows[0]);
            if (req.deviceTokenHash === deviceTokenHash) {
              await client.query('COMMIT');
              committed = true;
              return { kind: 'pending' as const, session, request: req, duplicate: true };
            }
            throw codedError('PENDING_EXISTS',
              'Is table ke liye ek order pehle se staff confirmation ka wait kar raha hai — thodi der me phir try karo ya staff ko bulao');
          }
          const rejects = await client.query(
            `SELECT decided_at FROM pending_order_requests
             WHERE table_id = $1 AND device_token_hash = $2 AND status = 'rejected'
               AND decided_at > now() - interval '30 minutes'
             ORDER BY decided_at DESC`,
            [table.id, deviceTokenHash],
          );
          if (rejects.rows.length) {
            const sinceMs = Date.now() - new Date(rejects.rows[0].decided_at).getTime();
            const cooldownMs = rejects.rows.length >= 3 ? 15 * 60_000 : 2 * 60_000;
            if (sinceMs < cooldownMs) {
              throw codedError('REJECT_COOLDOWN',
                'Staff ne abhi is table ke liye order confirm nahi kiya — kuchh der ruk kar ya staff se baat karke phir try karo');
            }
          }
          const snapshot = items.map((i) => ({
            menuItemId: i.menuItemId, name: i.name, pricePaise: i.pricePaise,
            quantity: i.quantity, note: i.note,
            variantName: i.variantName ?? null, addons: i.addons ?? [],
          }));
          const inserted = await client.query(
            `INSERT INTO pending_order_requests
               (restaurant_id, table_id, table_label, session_id, device_token_hash,
                items, total_paise, status, reason, client_order_id, decided_at)
             VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10,
                     CASE WHEN $8 = 'approved' THEN now() ELSE NULL END)
             RETURNING *`,
            [
              table.restaurantId, table.id, table.label, session.id, deviceTokenHash,
              JSON.stringify(snapshot),
              items.reduce((sum, i) => sum + i.pricePaise * i.quantity, 0),
              mode === 'open' ? 'approved' : 'pending',
              session.status === 'billed' ? 'bill_pending' : 'occupied',
              context.clientOrderId ?? null,
            ],
          );
          await client.query(
            `UPDATE table_sessions
             SET pending_device_token_hashes = (
               SELECT ARRAY(SELECT DISTINCT unnest(pending_device_token_hashes || $2::text[]))
             )
             WHERE id = $1`,
            [session.id, [deviceTokenHash]],
          );
          await client.query('COMMIT');
          committed = true;
          return {
            kind: 'pending' as const, session,
            request: toPendingRequest(inserted.rows[0]), duplicate: false,
          };
        }
        case 'create': {
          const inserted = await client.query(
            'INSERT INTO table_sessions (restaurant_id, table_id, pin) VALUES ($1, $2, $3) RETURNING *',
            [table.restaurantId, table.id, generatePin()],
          );
          session = toSession(inserted.rows[0]);
          break;
        }
        default:
          break;
      }
      if (!session) throw codedError('TABLE_NOT_OPEN', 'No open session');

      if (context.clientOrderId) {
        const dup = await client.query(
          'SELECT id FROM orders WHERE session_id = $1 AND client_order_id = $2',
          [session.id, context.clientOrderId],
        );
        if (dup.rows.length) {
          await client.query('COMMIT');
          committed = true;
          const order = await this.getOrder(dup.rows[0].id);
          return { kind: 'order' as const, session, order: order!, duplicate: true };
        }
      }

      if (deviceTokenHash && !session.deviceTokenHashes.includes(deviceTokenHash)) {
        const updated = await client.query(
          `UPDATE table_sessions
           SET device_token_hashes = device_token_hashes || $2::text[],
               pending_device_token_hashes = array_remove(pending_device_token_hashes, $3)
           WHERE id = $1 RETURNING *`,
          [session.id, [deviceTokenHash], deviceTokenHash],
        );
        session = toSession(updated.rows[0]);
      }

      const orderId = await this.insertOrderPg(
        client, table, session, items, deviceTokenHash, context.clientOrderId ?? null,
      );
      await client.query('COMMIT');
      committed = true;
      const order = await this.getOrder(orderId);
      return { kind: 'order' as const, session, order: order!, duplicate: false };
    } catch (err) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async listPendingOrderRequests(restaurantId: string): Promise<PendingOrderRequest[]> {
    await this.expireStaleRequestsPg();
    const { rows } = await this.pool.query(
      `SELECT * FROM pending_order_requests
       WHERE restaurant_id = $1
         AND (status = 'pending' OR (status = 'approved' AND order_id IS NULL))
       ORDER BY created_at`,
      [restaurantId],
    );
    return rows.map(toPendingRequest);
  }

  async getPendingOrderRequest(id: string): Promise<PendingOrderRequest | null> {
    await this.expireStaleRequestsPg();
    const { rows } = await this.pool.query(
      'SELECT * FROM pending_order_requests WHERE id = $1', [id],
    );
    return rows.length ? toPendingRequest(rows[0]) : null;
  }

  async decidePendingOrderRequest(
    id: string,
    action: 'allow' | 'reject',
    staffId: string,
  ): Promise<{ request: PendingOrderRequest; order: Order | null; session: TableSession | null }> {
    const client: PoolClient = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const known = await client.query(
        'SELECT table_id FROM pending_order_requests WHERE id = $1', [id],
      );
      if (!known.rows.length) throw codedError('REQUEST_NOT_FOUND', 'Order request nahi mili');
      const tableId = known.rows[0].table_id as string;
      await client.query('SELECT id FROM dining_tables WHERE id = $1 FOR UPDATE', [tableId]);
      await this.expireStaleRequestsPg(client);
      const reqRows = await client.query(
        'SELECT * FROM pending_order_requests WHERE id = $1 FOR UPDATE', [id],
      );
      const request = toPendingRequest(reqRows.rows[0]);
      if (request.status !== 'pending') {
        throw codedError('REQUEST_DECIDED', 'Is request par pehle hi faisla ho chuka hai');
      }
      const tableRows = await client.query('SELECT * FROM dining_tables WHERE id = $1', [tableId]);
      const table = toTable(tableRows.rows[0]);
      let session: TableSession | null = null;
      if (request.sessionId) {
        const sRows = await client.query(
          'SELECT * FROM table_sessions WHERE id = $1', [request.sessionId],
        );
        session = sRows.rows.length ? toSession(sRows.rows[0]) : null;
      }
      if (session) {
        await client.query(
          `UPDATE table_sessions
           SET pending_device_token_hashes = array_remove(pending_device_token_hashes, $2)
           WHERE id = $1`,
          [session.id, request.deviceTokenHash],
        );
      }
      if (action === 'reject') {
        const updated = await client.query(
          `UPDATE pending_order_requests
           SET status = 'rejected', decided_by_staff_id = $2, decided_at = now(), updated_at = now()
           WHERE id = $1 RETURNING *`,
          [id, staffId],
        );
        await client.query('COMMIT');
        committed = true;
        return { request: toPendingRequest(updated.rows[0]), order: null, session };
      }
      await this.assertItemsAvailablePg(client, request.items);
      if (session && session.status === 'billed') {
        const updated = await client.query(
          `UPDATE pending_order_requests
           SET status = 'approved', decided_by_staff_id = $2, decided_at = now(),
               expires_at = now() + interval '30 minutes', updated_at = now()
           WHERE id = $1 RETURNING *`,
          [id, staffId],
        );
        await client.query('COMMIT');
        committed = true;
        return { request: toPendingRequest(updated.rows[0]), order: null, session };
      }
      let target = session && session.status === 'open' ? session : null;
      if (!target) {
        const openRows = await client.query(
          "SELECT * FROM table_sessions WHERE table_id = $1 AND status <> 'closed'",
          [tableId],
        );
        if (openRows.rows.length) {
          await client.query(
            `UPDATE pending_order_requests
             SET session_id = $2, reason = 'occupied', updated_at = now()
             WHERE id = $1`,
            [id, openRows.rows[0].id],
          );
          await client.query('COMMIT');
          committed = true;
          throw codedError('REQUEST_STALE',
            'Table par ab naya session chal raha hai — guest se confirm karke phir Allow karo');
        }
        const inserted = await client.query(
          'INSERT INTO table_sessions (restaurant_id, table_id, pin) VALUES ($1, $2, $3) RETURNING *',
          [table.restaurantId, table.id, generatePin()],
        );
        target = toSession(inserted.rows[0]);
      }
      if (!target.deviceTokenHashes.includes(request.deviceTokenHash)) {
        const updated = await client.query(
          `UPDATE table_sessions
           SET device_token_hashes = device_token_hashes || $2::text[]
           WHERE id = $1 RETURNING *`,
          [target.id, [request.deviceTokenHash]],
        );
        target = toSession(updated.rows[0]);
      }
      const orderId = await this.insertOrderPg(
        client, table, target, request.items, request.deviceTokenHash, request.clientOrderId,
      );
      const updatedReq = await client.query(
        `UPDATE pending_order_requests
         SET status = 'approved', order_id = $2, session_id = $3,
             decided_by_staff_id = $4, decided_at = now(), updated_at = now()
         WHERE id = $1 RETURNING *`,
        [id, orderId, target.id, staffId],
      );
      await client.query('COMMIT');
      committed = true;
      const order = await this.getOrder(orderId);
      return { request: toPendingRequest(updatedReq.rows[0]), order, session: target };
    } catch (err) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async remindPendingOrderRequest(
    id: string,
    deviceTokenHash: string,
  ): Promise<{ request: PendingOrderRequest; reminded: boolean } | null> {
    await this.expireStaleRequestsPg();
    const { rows } = await this.pool.query(
      'SELECT * FROM pending_order_requests WHERE id = $1', [id],
    );
    if (!rows.length) return null;
    const request = toPendingRequest(rows[0]);
    if (request.deviceTokenHash !== deviceTokenHash) return null;
    if (request.status !== 'pending') return { request, reminded: false };
    const last = request.lastRemindedAt ?? request.createdAt;
    if (Date.now() - last.getTime() < 2 * 60_000) return { request, reminded: false };
    const updated = await this.pool.query(
      `UPDATE pending_order_requests
       SET reminder_count = reminder_count + 1, last_reminded_at = now(),
           expires_at = now() + interval '10 minutes', updated_at = now()
       WHERE id = $1 AND status = 'pending' RETURNING *`,
      [id],
    );
    return updated.rows.length
      ? { request: toPendingRequest(updated.rows[0]), reminded: true }
      : { request, reminded: false };
  }

  async finalizePendingOrderRequest(
    id: string,
    deviceTokenHash: string,
  ): Promise<{ request: PendingOrderRequest; order: Order | null; session: TableSession | null } | null> {
    const client: PoolClient = await this.pool.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const known = await client.query(
        'SELECT table_id, device_token_hash FROM pending_order_requests WHERE id = $1', [id],
      );
      if (!known.rows.length || known.rows[0].device_token_hash !== deviceTokenHash) {
        await client.query('ROLLBACK');
        return null;
      }
      const tableId = known.rows[0].table_id as string;
      await client.query('SELECT id FROM dining_tables WHERE id = $1 FOR UPDATE', [tableId]);
      await this.expireStaleRequestsPg(client);
      const reqRows = await client.query(
        'SELECT * FROM pending_order_requests WHERE id = $1 FOR UPDATE', [id],
      );
      const request = toPendingRequest(reqRows.rows[0]);
      if (request.status === 'approved' && request.orderId) {
        await client.query('COMMIT');
        committed = true;
        const order = await this.getOrder(request.orderId);
        const session = order ? await this.getSession(order.sessionId) : null;
        return { request, order, session };
      }
      if (request.status !== 'approved') {
        await client.query('COMMIT');
        committed = true;
        return { request, order: null, session: null };
      }
      let oldSession: TableSession | null = null;
      if (request.sessionId) {
        const sRows = await client.query(
          'SELECT * FROM table_sessions WHERE id = $1', [request.sessionId],
        );
        oldSession = sRows.rows.length ? toSession(sRows.rows[0]) : null;
      }
      if (oldSession && oldSession.status !== 'closed') {
        await client.query('COMMIT');
        committed = true;
        return { request, order: null, session: oldSession };
      }
      const tableRows = await client.query('SELECT * FROM dining_tables WHERE id = $1', [tableId]);
      const table = toTable(tableRows.rows[0]);
      const openRows = await client.query(
        "SELECT * FROM table_sessions WHERE table_id = $1 AND status <> 'closed'",
        [tableId],
      );
      if (openRows.rows.length) {
        const open = toSession(openRows.rows[0]);
        const updated = await client.query(
          `UPDATE pending_order_requests
           SET status = 'pending', session_id = $2, reason = 'occupied',
               decided_by_staff_id = NULL, decided_at = NULL,
               expires_at = now() + interval '10 minutes', updated_at = now()
           WHERE id = $1 RETURNING *`,
          [id, open.id],
        );
        await client.query('COMMIT');
        committed = true;
        return { request: toPendingRequest(updated.rows[0]), order: null, session: open };
      }
      await this.assertItemsAvailablePg(client, request.items);
      const inserted = await client.query(
        `INSERT INTO table_sessions (restaurant_id, table_id, pin, device_token_hashes)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [table.restaurantId, table.id, generatePin(), [request.deviceTokenHash]],
      );
      const session = toSession(inserted.rows[0]);
      const orderId = await this.insertOrderPg(
        client, table, session, request.items, request.deviceTokenHash, request.clientOrderId,
      );
      const updatedReq = await client.query(
        `UPDATE pending_order_requests
         SET order_id = $2, session_id = $3, updated_at = now()
         WHERE id = $1 RETURNING *`,
        [id, orderId, session.id],
      );
      await client.query('COMMIT');
      committed = true;
      const order = await this.getOrder(orderId);
      return { request: toPendingRequest(updatedReq.rows[0]), order, session };
    } catch (err) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  async getOrder(id: string): Promise<Order | null> {
    const { rows } = await this.pool.query('SELECT * FROM orders WHERE id = $1', [id]);
    const orders = await this.hydrateOrders(rows);
    return orders[0] ?? null;
  }

  async updateOrderStatus(
    id: string,
    status: OrderStatus,
    cancel?: { reason: string; by: string },
  ): Promise<Order> {
    if (status === 'cancelled' && cancel) {
      await this.pool.query(
        `UPDATE orders SET status = $2, cancel_reason = $3, cancelled_by = $4,
           cancelled_at = now(), updated_at = now() WHERE id = $1`,
        [id, status, cancel.reason, cancel.by],
      );
    } else {
      await this.pool.query('UPDATE orders SET status = $2, updated_at = now() WHERE id = $1', [
        id,
        status,
      ]);
    }
    const order = await this.getOrder(id);
    if (!order) throw new Error(`Order ${id} not found`);
    return order;
  }

  async listKitchenQueue(restaurantId: string): Promise<Order[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM orders
       WHERE restaurant_id = $1 AND status = ANY($2::text[])
       ORDER BY created_at`,
      [restaurantId, KITCHEN_QUEUE_STATUSES],
    );
    return this.hydrateOrders(rows);
  }

  async listActiveOrders(restaurantId: string): Promise<Order[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM orders
       WHERE restaurant_id = $1 AND status NOT IN ('paid', 'cancelled')
       ORDER BY created_at`,
      [restaurantId],
    );
    return this.hydrateOrders(rows);
  }

  async createBill(session: TableSession, gstRateBps: number): Promise<Bill> {
    const orders = await this.listOrdersBySession(session.id);
    const lines = orders
      .filter((o) => o.status !== 'cancelled')
      .flatMap((o) => o.items.map((i) => ({ pricePaise: i.pricePaise, quantity: i.quantity })));
    const base = computeBill(lines, gstRateBps);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      // Gap-free bill number: restaurant row lock + counter increment ek
      // transaction me — do bill ek saath banein to bhi number nahi takrayega.
      const rest = await client.query(
        `UPDATE restaurants SET next_bill_seq = next_bill_seq + 1
         WHERE id = $1
         RETURNING next_bill_seq - 1 AS seq, packaging_charge_paise, round_off_enabled`,
        [session.restaurantId],
      );
      const seq = rest.rows[0]?.seq ?? 1;
      const packagingPaise = session.orderType !== 'dinein'
        ? (rest.rows[0]?.packaging_charge_paise ?? 0) : 0;
      const totals = computeAdjustedBill(base.subtotalPaise, gstRateBps, {
        packagingPaise,
        roundOffEnabled: rest.rows[0]?.round_off_enabled ?? false,
      });
      const { rows } = await client.query(
        `INSERT INTO bills (restaurant_id, session_id, subtotal_paise, cgst_paise, sgst_paise, total_paise,
           bill_number, packaging_paise, round_off_paise)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
        [
          session.restaurantId,
          session.id,
          totals.subtotalPaise,
          totals.cgstPaise,
          totals.sgstPaise,
          totals.totalPaise,
          `B-${String(seq).padStart(6, '0')}`,
          totals.packagingPaise,
          totals.roundOffPaise,
        ],
      );
      await client.query(
        "UPDATE orders SET status = 'billed', updated_at = now() WHERE session_id = $1 AND status = 'served'",
        [session.id],
      );
      await client.query("UPDATE table_sessions SET status = 'billed' WHERE id = $1", [
        session.id,
      ]);
      await client.query('COMMIT');
      return toBill(rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async getBill(id: string): Promise<Bill | null> {
    return this.one('SELECT * FROM bills WHERE id = $1', [id], toBill);
  }

  async getBillBySession(sessionId: string): Promise<Bill | null> {
    return this.one('SELECT * FROM bills WHERE session_id = $1', [sessionId], toBill);
  }

  async attachRazorpayOrder(billId: string, razorpayOrderId: string): Promise<Bill> {
    const row = await this.one(
      'UPDATE bills SET razorpay_order_id = $2 WHERE id = $1 RETURNING *',
      [billId, razorpayOrderId],
      toBill,
    );
    if (!row) throw new Error(`Bill ${billId} not found`);
    return row;
  }

  async getBillByRazorpayOrderId(razorpayOrderId: string): Promise<Bill | null> {
    return this.one(
      'SELECT * FROM bills WHERE razorpay_order_id = $1',
      [razorpayOrderId],
      toBill,
    );
  }

  async claimBillPayment(billId: string, utr: string | null): Promise<Bill> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT * FROM bills WHERE id = $1 FOR UPDATE', [
        billId,
      ]);
      if (!rows.length) throw new Error(`Bill ${billId} not found`);
      const bill = toBill(rows[0]);
      if (bill.status === 'paid') throw codedError('BILL_PAID', 'Bill is already paid');
      if (utr) {
        const dup = await client.query(
          `SELECT id FROM bills
           WHERE restaurant_id = $1 AND id <> $2 AND payment_utr = $3
             AND (status = 'paid' OR payment_claim_status = 'pending') LIMIT 1`,
          [bill.restaurantId, billId, utr],
        );
        if (dup.rows.length) {
          throw codedError(
            'DUPLICATE_UTR',
            'Ye UTR number pehle hi kisi aur bill par use ho chuka hai. Sahi UTR daalo ya counter par staff ko dikhao.',
          );
        }
      }
      const updated = await client.query(
        `UPDATE bills SET payment_claim_status = 'pending', claimed_method = 'upi',
           claimed_at = now(), payment_utr = $2
         WHERE id = $1 RETURNING *`,
        [billId, utr],
      );
      await client.query('COMMIT');
      return toBill(updated.rows[0]);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async rejectPaymentClaim(billId: string, reason: PaymentRejectReason): Promise<Bill> {
    const row = await this.one(
      `UPDATE bills SET payment_claim_status = 'rejected',
         payment_rejected_count = payment_rejected_count + 1,
         last_payment_reject_reason = $2,
         payment_utr = NULL, claimed_at = NULL, claimed_method = NULL
       WHERE id = $1 AND status = 'unpaid' RETURNING *`,
      [billId, reason],
      toBill,
    );
    if (!row) {
      const bill = await this.getBill(billId);
      if (!bill) throw new Error(`Bill ${billId} not found`);
      throw codedError('BILL_PAID', 'Bill is already paid');
    }
    return row;
  }

  async listPendingPaymentClaims(restaurantId: string) {
    const { rows } = await this.pool.query(
      `SELECT b.*, COALESCE(t.label, 'Token ' || s.token_number::text, '') AS table_label FROM bills b
       JOIN table_sessions s ON s.id = b.session_id
       LEFT JOIN dining_tables t ON t.id = s.table_id
       WHERE b.restaurant_id = $1 AND b.status = 'unpaid'
         AND b.payment_claim_status = 'pending'
       ORDER BY b.claimed_at ASC NULLS LAST`,
      [restaurantId],
    );
    return rows.map((r) => ({
      bill: toBill(r),
      tableLabel: r.table_label ?? '',
      sessionId: r.session_id,
    }));
  }

  async markBillPaid(
    billId: string,
    method: PaymentMethod,
    razorpayPaymentId: string | null,
    opts?: { utr?: string | null; verifiedByStaffId?: string | null },
  ): Promise<{ bill: Bill; alreadyPaid: boolean }> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query('SELECT * FROM bills WHERE id = $1 FOR UPDATE', [
        billId,
      ]);
      if (!rows.length) throw new Error(`Bill ${billId} not found`);
      const bill = toBill(rows[0]);
      if (bill.status === 'paid') {
        await client.query('COMMIT');
        return { bill, alreadyPaid: true };
      }
      const utr = opts?.utr ?? bill.paymentUtr;
      if (method === 'upi' && utr) {
        const dup = await client.query(
          `SELECT id FROM bills
           WHERE restaurant_id = $1 AND id <> $2 AND payment_utr = $3
             AND (status = 'paid' OR payment_claim_status = 'pending') LIMIT 1`,
          [bill.restaurantId, billId, utr],
        );
        if (dup.rows.length) {
          throw codedError(
            'DUPLICATE_UTR',
            'Ye UTR number pehle hi kisi aur bill par confirm ho chuka hai — ek payment se do bill clear nahi honge. Apne UPI app me dobara check karo.',
          );
        }
      }
      const updated = await client.query(
        `UPDATE bills
         SET status = 'paid', payment_method = $2, razorpay_payment_id = $3, paid_at = now(),
             payment_utr = CASE WHEN $2 = 'upi' THEN $4 ELSE payment_utr END,
             payment_claim_status = 'none', verified_at = now(), verified_by_staff_id = $5
         WHERE id = $1 RETURNING *`,
        [billId, method, razorpayPaymentId, utr, opts?.verifiedByStaffId ?? null],
      );
      await client.query(
        "UPDATE orders SET status = 'paid', updated_at = now() WHERE session_id = $1 AND status = 'billed'",
        [bill.sessionId],
      );
      await client.query(
        "UPDATE table_sessions SET status = 'closed', closed_at = now() WHERE id = $1",
        [bill.sessionId],
      );
      // Printed table QR is PERMANENT (see MemoryStore.markBillPaid):
      // never rotate on payment; manual admin rotation only.
      await client.query('COMMIT');
      return { bill: toBill(updated.rows[0]), alreadyPaid: false };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async recordPaymentSms(input: {
    restaurantId: string;
    sender: string;
    amountPaise: number;
    utr: string | null;
    bank: string | null;
    bodyHash: string;
    redactedBody: string;
    receivedAt: Date;
  }): Promise<{ evidence: PaymentSmsEvidence; duplicate: boolean }> {
    const inserted = await this.one(
      `INSERT INTO payment_sms_evidence
         (restaurant_id, sender, amount_paise, utr, bank, body_hash, redacted_body, received_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (restaurant_id, body_hash) DO NOTHING RETURNING *`,
      [
        input.restaurantId,
        input.sender,
        input.amountPaise,
        input.utr,
        input.bank,
        input.bodyHash,
        input.redactedBody,
        input.receivedAt.toISOString(),
      ],
      toSmsEvidence,
    );
    if (inserted) return { evidence: inserted, duplicate: false };
    const existing = await this.one(
      'SELECT * FROM payment_sms_evidence WHERE restaurant_id = $1 AND body_hash = $2',
      [input.restaurantId, input.bodyHash],
      toSmsEvidence,
    );
    return { evidence: existing!, duplicate: true };
  }

  async updatePaymentSmsEvidence(
    id: string,
    patch: { status: PaymentSmsEvidence['status']; matchedBillId: string | null },
  ): Promise<PaymentSmsEvidence | null> {
    return this.one(
      'UPDATE payment_sms_evidence SET status = $2, matched_bill_id = $3 WHERE id = $1 RETURNING *',
      [id, patch.status, patch.matchedBillId],
      toSmsEvidence,
    );
  }

  async listPaymentSmsEvidence(restaurantId: string, limit: number) {
    return this.many(
      `SELECT * FROM payment_sms_evidence WHERE restaurant_id = $1
       ORDER BY received_at DESC LIMIT $2`,
      [restaurantId, limit],
      toSmsEvidence,
    );
  }

  async listUnpaidBills(restaurantId: string) {
    const { rows } = await this.pool.query(
      `SELECT b.*, COALESCE(t.label, 'Token ' || s.token_number::text, '') AS table_label FROM bills b
       JOIN table_sessions s ON s.id = b.session_id
       LEFT JOIN dining_tables t ON t.id = s.table_id
       WHERE b.restaurant_id = $1 AND b.status = 'unpaid'
       ORDER BY b.created_at ASC`,
      [restaurantId],
    );
    return rows.map((r) => ({
      bill: toBill(r),
      tableLabel: r.table_label ?? '',
      sessionId: r.session_id,
    }));
  }

  async recordWebhookEvent(eventId: string, eventType: string): Promise<boolean> {
    const { rowCount } = await this.pool.query(
      'INSERT INTO webhook_events (event_id, event_type) VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [eventId, eventType],
    );
    return rowCount === 1;
  }

  async daySummary(restaurantId: string, date: string): Promise<DaySummary> {
    // IST business day as a UTC range; computeDaySummary does the math so
    // Postgres and memory stores can never disagree.
    const { start, end } = istDayRange(date);
    const { rows: orderRows } = await this.pool.query(
      `SELECT * FROM orders
       WHERE restaurant_id = $1 AND created_at >= $2 AND created_at < $3
       ORDER BY created_at`,
      [restaurantId, start.toISOString(), end.toISOString()],
    );
    const orders = await this.hydrateOrders(orderRows);
    const bills = await this.many(
      `SELECT * FROM bills
       WHERE restaurant_id = $1 AND status = 'paid' AND paid_at >= $2 AND paid_at < $3`,
      [restaurantId, start.toISOString(), end.toISOString()],
      toBill,
    );
    const printLogs = await this.many(
      `SELECT * FROM print_logs
       WHERE restaurant_id = $1 AND created_at >= $2 AND created_at < $3`,
      [restaurantId, start.toISOString(), end.toISOString()],
      toPrintLog,
    );
    return computeDaySummary(date, orders, bills, printLogs);
  }

  async resetRestaurantData(restaurantId: string) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('DELETE FROM print_logs WHERE restaurant_id = $1', [restaurantId]);
      await client.query('DELETE FROM bill_payments WHERE restaurant_id = $1', [restaurantId]);
      await client.query('DELETE FROM guest_calls WHERE restaurant_id = $1', [restaurantId]);
      await client.query('DELETE FROM audit_logs WHERE restaurant_id = $1', [restaurantId]);
      await client.query('DELETE FROM day_closes WHERE restaurant_id = $1', [restaurantId]);
      await client.query('DELETE FROM pending_order_requests WHERE restaurant_id = $1', [restaurantId]);
      await client.query(
        'UPDATE restaurants SET next_bill_seq = 1, token_seq = 0, token_seq_date = NULL WHERE id = $1',
        [restaurantId]);
      const sms = await client.query(
        'DELETE FROM payment_sms_evidence WHERE restaurant_id = $1', [restaurantId]);
      const bills = await client.query(
        'DELETE FROM bills WHERE restaurant_id = $1', [restaurantId]);
      const orders = await client.query(
        'DELETE FROM orders WHERE restaurant_id = $1', [restaurantId]);
      const sessions = await client.query(
        'DELETE FROM table_sessions WHERE restaurant_id = $1', [restaurantId]);
      await client.query('COMMIT');
      return {
        bills: bills.rowCount ?? 0, orders: orders.rowCount ?? 0,
        sessions: sessions.rowCount ?? 0, smsEvidence: sms.rowCount ?? 0,
      };
    } catch (err) { await client.query('ROLLBACK'); throw err; }
    finally { client.release(); }
  }

  async deleteMenuItem(id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('DELETE FROM menu_items WHERE id = $1', [id]);
    return (rowCount ?? 0) > 0;
  }

  async deleteTable(id: string): Promise<boolean> {
    const { rowCount } = await this.pool.query('DELETE FROM dining_tables WHERE id = $1', [id]);
    return (rowCount ?? 0) > 0;
  }

  async createBillSplits(billId: string, amountsPaise: number[]): Promise<BillSplit[]> {
    const existing = await this.listBillSplits(billId);
    if (existing.length) return existing;
    const bill = await this.getBill(billId);
    if (!bill) throw new Error(`Bill ${billId} not found`);
    const out: BillSplit[] = [];
    for (let i = 0; i < amountsPaise.length; i += 1) {
      const { rows } = await this.pool.query(
        `INSERT INTO bill_splits (bill_id, restaurant_id, label, amount_paise)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [billId, bill.restaurantId, `Hissa ${i + 1}`, amountsPaise[i]],
      );
      out.push(toBillSplit(rows[0]));
    }
    return out;
  }

  async listBillSplits(billId: string): Promise<BillSplit[]> {
    return this.many(
      'SELECT * FROM bill_splits WHERE bill_id = $1 ORDER BY created_at, label',
      [billId], toBillSplit);
  }

  async payBillSplit(splitId: string, method: PaymentMethod, staffId: string | null) {
    const { rows } = await this.pool.query(
      `UPDATE bill_splits SET status = 'paid', method = $2,
         paid_at = COALESCE(paid_at, now()), collected_by_staff_id = $3
       WHERE id = $1 RETURNING *`,
      [splitId, method, staffId]);
    if (!rows.length) return null;
    const split = toBillSplit(rows[0]);
    let bill = await this.getBill(split.billId);
    if (!bill) return null;
    let billPaid = bill.status === 'paid';
    if (!billPaid) {
      const all = await this.listBillSplits(split.billId);
      if (all.length > 0 && all.every((s) => s.status === 'paid')) {
        const done = await this.markBillPaid(bill.id, method, null, { verifiedByStaffId: staffId });
        bill = done.bill; billPaid = true;
      }
    }
    return { split, bill, billPaid };
  }

  async listPrintLogs(kind: 'bill' | 'kot', refId: string): Promise<PrintLog[]> {
    return this.many(
      'SELECT * FROM print_logs WHERE kind = $1 AND ref_id = $2 ORDER BY print_number',
      [kind, refId], toPrintLog);
  }

  async recordPrint(input: {
    restaurantId: string; kind: 'bill' | 'kot'; refId: string;
    reason: string | null; printedByStaffId: string | null;
    printedByEmail: string | null; override: boolean;
  }): Promise<PrintLog> {
    const existing = await this.listPrintLogs(input.kind, input.refId);
    const { rows } = await this.pool.query(
      `INSERT INTO print_logs
         (restaurant_id, kind, ref_id, print_number, reason,
          printed_by_staff_id, printed_by_email, override)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
      [input.restaurantId, input.kind, input.refId, existing.length + 1,
       input.reason, input.printedByStaffId, input.printedByEmail, input.override],
    );
    return toPrintLog(rows[0]);
  }

  async getLastPaidBillForTable(tableId: string) {
    const bill = await this.one(
      `SELECT b.* FROM bills b
       JOIN table_sessions s ON s.id = b.session_id
       WHERE s.table_id = $1 AND b.status = 'paid'
       ORDER BY b.paid_at DESC NULLS LAST LIMIT 1`,
      [tableId],
      toBill,
    );
    if (!bill) return null;
    const session = await this.getSession(bill.sessionId);
    if (!session) return null;
    return { bill, session, orders: await this.listOrdersBySession(session.id) };
  }
  /* ---- P0 (29 Dec 2026) ---- */

  async updateBillAdjustments(billId: string, patch: BillPatch): Promise<Bill | null> {
    const bill = await this.getBill(billId);
    if (!bill) return null;
    const next = { ...bill, ...patch };
    const restaurant = await this.getRestaurant(bill.restaurantId);
    const totals = computeAdjustedBill(bill.subtotalPaise, restaurant?.gstRateBps ?? 500, {
      discountPaise: next.discountPaise,
      serviceChargePaise: next.serviceChargePaise,
      packagingPaise: bill.packagingPaise,
      roundOffEnabled: restaurant?.roundOffEnabled ?? false,
      isNc: next.isNc,
    });
    return this.one(
      `UPDATE bills SET cgst_paise = $2, sgst_paise = $3, total_paise = $4,
         discount_paise = $5, discount_reason = $6, discount_by_staff_id = $7,
         discount_approved_by_staff_id = $8, service_charge_paise = $9,
         round_off_paise = $10, is_nc = $11, status = $12, void_reason = $13,
         void_by_staff_id = $14, void_at = $15, refund_method = $16
       WHERE id = $1 RETURNING *`,
      [billId, totals.cgstPaise, totals.sgstPaise, totals.totalPaise,
       totals.discountPaise, next.discountReason, next.discountByStaffId,
       next.discountApprovedByStaffId, next.serviceChargePaise,
       totals.roundOffPaise, next.isNc, next.status, next.voidReason,
       next.voidByStaffId, next.voidAt, next.refundMethod],
      toBill);
  }

  async listBillPayments(billId: string): Promise<BillPayment[]> {
    return this.many(
      'SELECT * FROM bill_payments WHERE bill_id = $1 ORDER BY created_at',
      [billId], toBillPayment);
  }

  async addBillPayment(input: {
    billId: string; amountPaise: number;
    method: PaymentMethod; staffId: string | null;
  }) {
    const bill = await this.getBill(input.billId);
    if (!bill) return null;
    const payment = await this.one(
      `INSERT INTO bill_payments (bill_id, restaurant_id, amount_paise, method, collected_by_staff_id)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [bill.id, bill.restaurantId, input.amountPaise, input.method, input.staffId],
      toBillPayment);
    const all = await this.listBillPayments(bill.id);
    const paidPaise = all.reduce((sum, x) => sum + x.amountPaise, 0);
    const remainingPaise = Math.max(0, bill.totalPaise - paidPaise);
    let billPaid = bill.status === 'paid';
    let current = bill;
    if (!billPaid && remainingPaise === 0) {
      const done = await this.markBillPaid(bill.id, input.method, null, { verifiedByStaffId: input.staffId });
      current = done.bill; billPaid = true;
    }
    return { payment: payment!, bill: current, paidPaise, remainingPaise, billPaid };
  }

  async transferSession(sessionId: string, toTableId: string): Promise<TableSession | null> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('UPDATE orders SET table_id = $2 WHERE session_id = $1', [sessionId, toTableId]);
      const { rows } = await client.query(
        "UPDATE table_sessions SET table_id = $2 WHERE id = $1 AND status <> 'closed' RETURNING *",
        [sessionId, toTableId]);
      await client.query('COMMIT');
      return rows.length ? toSession(rows[0]) : null;
    } catch (err) { await client.query('ROLLBACK'); throw err; }
    finally { client.release(); }
  }

  async createTakeawayOrder(input: {
    restaurantId: string; orderType: 'dinein' | 'takeaway' | 'counter';
    items: NewOrderItem[]; guestName: string | null; guestPhone: string | null;
  }) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const today = istDateString(new Date());
      const rest = await client.query(
        `UPDATE restaurants
         SET token_seq = CASE WHEN token_seq_date = $2 THEN token_seq + 1 ELSE 1 END,
             token_seq_date = $2
         WHERE id = $1 RETURNING token_seq`,
        [input.restaurantId, today]);
      const tokenNumber = rest.rows[0]?.token_seq ?? 1;
      const sess = await client.query(
        `INSERT INTO table_sessions (restaurant_id, table_id, order_type, token_number, guest_name, guest_phone)
         VALUES ($1, NULL, $2, $3, $4, $5) RETURNING *`,
        [input.restaurantId, input.orderType, tokenNumber, input.guestName, input.guestPhone]);
      const session = toSession(sess.rows[0]);
      const ord = await client.query(
        `INSERT INTO orders (restaurant_id, session_id, table_id, order_type, token_number, is_first_in_session)
         VALUES ($1, $2, NULL, $3, $4, true) RETURNING *`,
        [input.restaurantId, session.id, input.orderType, tokenNumber]);
      const orderId = ord.rows[0].id;
      for (const item of input.items) {
        await client.query(
          `INSERT INTO order_items (order_id, menu_item_id, name, price_paise, quantity, note, variant_name, addons)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb)`,
          [orderId, item.menuItemId, item.name, item.pricePaise, item.quantity, item.note,
           item.variantName ?? null, JSON.stringify(item.addons ?? [])]);
      }
      await client.query('COMMIT');
      const order = await this.getOrder(orderId);
      return { session, order: order! };
    } catch (err) { await client.query('ROLLBACK'); throw err; }
    finally { client.release(); }
  }

  async listOpenTakeawaySessions(restaurantId: string): Promise<TableSession[]> {
    return this.many(
      `SELECT * FROM table_sessions
       WHERE restaurant_id = $1 AND status <> 'closed' AND order_type <> 'dinein'
       ORDER BY opened_at`,
      [restaurantId], toSession);
  }

  async createGuestCall(input: {
    restaurantId: string; tableId: string; tableLabel: string;
    sessionId: string | null; type: GuestCall['type'];
  }): Promise<GuestCall> {
    const existing = await this.one(
      `SELECT * FROM guest_calls
       WHERE table_id = $1 AND type = $2 AND status = 'open' ORDER BY created_at LIMIT 1`,
      [input.tableId, input.type], toGuestCall);
    if (existing) return existing;
    const row = await this.one(
      `INSERT INTO guest_calls (restaurant_id, table_id, table_label, session_id, type)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [input.restaurantId, input.tableId, input.tableLabel, input.sessionId, input.type],
      toGuestCall);
    return row!;
  }

  async listOpenGuestCalls(restaurantId: string): Promise<GuestCall[]> {
    return this.many(
      `SELECT * FROM guest_calls WHERE restaurant_id = $1 AND status = 'open'
       ORDER BY created_at`,
      [restaurantId], toGuestCall);
  }

  async completeGuestCall(id: string, staffId: string | null): Promise<GuestCall | null> {
    return this.one(
      `UPDATE guest_calls SET status = 'done', done_at = now(), done_by_staff_id = $2
       WHERE id = $1 RETURNING *`,
      [id, staffId], toGuestCall);
  }

  async addAuditLog(input: Omit<AuditLogEntry, 'id' | 'createdAt'>): Promise<AuditLogEntry> {
    const row = await this.one(
      `INSERT INTO audit_logs
         (restaurant_id, actor_staff_id, actor_email, actor_role, action,
          entity_type, entity_id, details, reason)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [input.restaurantId, input.actorStaffId, input.actorEmail, input.actorRole,
       input.action, input.entityType, input.entityId, input.details, input.reason],
      toAuditLog);
    return row!;
  }

  async listAuditLog(restaurantId: string, limit: number): Promise<AuditLogEntry[]> {
    return this.many(
      `SELECT * FROM audit_logs WHERE restaurant_id = $1
       ORDER BY created_at DESC LIMIT $2`,
      [restaurantId, limit], toAuditLog);
  }

  async createDayClose(input: Omit<DayClose, 'id' | 'createdAt'>): Promise<DayClose> {
    const row = await this.one(
      `INSERT INTO day_closes
         (restaurant_id, date, expected_cash_paise, counted_cash_paise, variance_paise,
          summary, exceptions, closed_by_staff_id, closed_by_email)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,$9) RETURNING *`,
      [input.restaurantId, input.date, input.expectedCashPaise, input.countedCashPaise,
       input.variancePaise, JSON.stringify(input.summary), JSON.stringify(input.exceptions),
       input.closedByStaffId, input.closedByEmail],
      toDayClose);
    return row!;
  }

  async getDayClose(restaurantId: string, date: string): Promise<DayClose | null> {
    return this.one(
      'SELECT * FROM day_closes WHERE restaurant_id = $1 AND date = $2',
      [restaurantId, date], toDayClose);
  }

  async listDayCloses(restaurantId: string, limit: number): Promise<DayClose[]> {
    return this.many(
      'SELECT * FROM day_closes WHERE restaurant_id = $1 ORDER BY date DESC LIMIT $2',
      [restaurantId, limit], toDayClose);
  }

  async listBillsInRange(restaurantId: string, fromDate: string, toDate: string): Promise<Bill[]> {
    const { start } = istDayRange(fromDate);
    const { end } = istDayRange(toDate);
    return this.many(
      `SELECT * FROM bills WHERE restaurant_id = $1
         AND ((paid_at >= $2 AND paid_at < $3) OR (created_at >= $2 AND created_at < $3))
       ORDER BY created_at`,
      [restaurantId, start.toISOString(), end.toISOString()], toBill);
  }

  async listOrdersInRange(restaurantId: string, fromDate: string, toDate: string): Promise<Order[]> {
    const { start } = istDayRange(fromDate);
    const { end } = istDayRange(toDate);
    const { rows } = await this.pool.query(
      `SELECT * FROM orders WHERE restaurant_id = $1
         AND created_at >= $2 AND created_at < $3 ORDER BY created_at`,
      [restaurantId, start.toISOString(), end.toISOString()]);
    return this.hydrateOrders(rows);
  }

  async listPrintLogsInRange(restaurantId: string, fromDate: string, toDate: string): Promise<PrintLog[]> {
    const { start } = istDayRange(fromDate);
    const { end } = istDayRange(toDate);
    return this.many(
      `SELECT * FROM print_logs WHERE restaurant_id = $1
         AND created_at >= $2 AND created_at < $3 ORDER BY created_at`,
      [restaurantId, start.toISOString(), end.toISOString()], toPrintLog);
  }
}
