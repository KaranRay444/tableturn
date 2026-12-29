-- TableTurn schema (PostgreSQL / Neon). Applied idempotently on boot.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS restaurants (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  gst_rate_bps INTEGER NOT NULL DEFAULT 500,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS dining_tables (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  qr_token TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS menu_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  price_paise INTEGER NOT NULL CHECK (price_paise >= 0),
  category TEXT NOT NULL DEFAULT 'Main',
  is_available BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS staff_users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin', 'waiter', 'kitchen', 'cashier')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS table_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'billed', 'closed')),
  opened_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  closed_at TIMESTAMPTZ
);

-- At most one un-closed session per table, enforced by the database itself.
CREATE UNIQUE INDEX IF NOT EXISTS one_open_session_per_table
  ON table_sessions (table_id) WHERE status <> 'closed';

CREATE TABLE IF NOT EXISTS orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  session_id UUID NOT NULL REFERENCES table_sessions(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'placed'
    CHECK (status IN ('placed','accepted','preparing','ready','served','billed','paid','cancelled')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS orders_kitchen_queue
  ON orders (restaurant_id, status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  menu_item_id UUID NOT NULL REFERENCES menu_items(id),
  name TEXT NOT NULL,
  price_paise INTEGER NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  note TEXT
);

CREATE TABLE IF NOT EXISTS bills (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  session_id UUID NOT NULL UNIQUE REFERENCES table_sessions(id) ON DELETE CASCADE,
  subtotal_paise INTEGER NOT NULL,
  cgst_paise INTEGER NOT NULL,
  sgst_paise INTEGER NOT NULL,
  total_paise INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid', 'paid')),
  razorpay_order_id TEXT UNIQUE,
  razorpay_payment_id TEXT,
  payment_method TEXT CHECK (payment_method IN ('online', 'cash')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);

-- Webhook deliveries are at-least-once; this table makes handling idempotent.
CREATE TABLE IF NOT EXISTS webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Menu badges (added 24 Dec 2026; idempotent for existing databases).
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS is_veg BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS spice_level INTEGER;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS prep_minutes INTEGER;

-- Anti-mischief session lock + Table PIN (added 25 Dec 2026; idempotent).
-- First guest device binds to the session (hash only); a different phone
-- scanning the same QR is refused until staff approve it or it enters the
-- session PIN. PIN regenerates every session and is never printed.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS pin_mode_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS device_token_hashes TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS pending_device_token_hashes TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS join_window_until TIMESTAMPTZ;
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS pin TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS is_first_in_session BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS client_order_id TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS device_token_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_client_order_id_per_session
  ON orders (session_id, client_order_id) WHERE client_order_id IS NOT NULL;

-- Owner dashboard + menu photos (added 29 Dec 2026; idempotent).
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS plan_status TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS image_url TEXT;

-- Payment settings (added 29 Dec 2026; idempotent). Restaurant admin edits
-- UPI ID + accepted methods from their own login; guests see a UPI QR only
-- when accept_upi is on AND upi_id is set — never a fake QR.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS upi_id TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS accept_upi BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS accept_cash BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS accept_card BOOLEAN NOT NULL DEFAULT true;
-- Bills can now settle by UPI/card at the counter too (staff-confirmed).
DO $$
BEGIN
  ALTER TABLE bills DROP CONSTRAINT IF EXISTS bills_payment_method_check;
  ALTER TABLE bills ADD CONSTRAINT bills_payment_method_check
    CHECK (payment_method IN ('online', 'cash', 'upi', 'card'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Monthly subscription (added 29 Dec 2026; idempotent). Owner-managed,
-- amount nullable = free/trial until Karan fixes pricing. Expiry warns
-- only, never blocks.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_amount_paise INTEGER;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'trial';
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_start_date DATE;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_renewal_date DATE;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_last_paid_date DATE;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS subscription_last_paid_method TEXT;

-- Manual UPI payment verification (added 29 Dec 2026; idempotent).
-- Guest claims payment (optional 12-digit UTR), staff verify in their own
-- UPI app/bank and confirm or reject. Audit fields stay on the bill.
ALTER TABLE bills ADD COLUMN IF NOT EXISTS payment_claim_status TEXT NOT NULL DEFAULT 'none';
ALTER TABLE bills ADD COLUMN IF NOT EXISTS claimed_method TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS claimed_at TIMESTAMPTZ;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS payment_utr TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS verified_by_staff_id TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS payment_rejected_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS last_payment_reject_reason TEXT;
CREATE INDEX IF NOT EXISTS bills_pending_claims
  ON bills (restaurant_id, payment_claim_status) WHERE payment_claim_status = 'pending';

-- SMS auto-verification (added 29 Dec 2026; idempotent). Restaurant phone
-- forwards bank credit SMS to a secret per-restaurant webhook; unique
-- amount/UTR match auto-confirms, ambiguous SMS stays as staff evidence.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS sms_webhook_token TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS last_sms_at TIMESTAMPTZ;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS last_sms_status TEXT;
CREATE TABLE IF NOT EXISTS payment_sms_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  sender TEXT NOT NULL DEFAULT '',
  amount_paise INTEGER NOT NULL,
  utr TEXT,
  bank TEXT,
  body_hash TEXT NOT NULL,
  redacted_body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'evidence',
  matched_bill_id UUID,
  received_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_sms_body_hash_per_restaurant
  ON payment_sms_evidence (restaurant_id, body_hash);

-- Cancel reason (Karan, 29 Dec 2026; idempotent).
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancel_reason TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_by TEXT;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ;

-- Open/closed toggle + timing note (Batch A, 29 Dec 2026; idempotent).
-- Closed blocks new guest orders/sessions only; existing sessions can
-- still bill/pay, staff login keeps working (unlike is_active).
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS is_open BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS opening_hours_note TEXT;

-- Branding (Settings, 29 Dec 2026; idempotent): admin logo (small
-- data:image URL), custom receipt footer line, GSTIN for the receipt.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS receipt_footer TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS gstin TEXT;

-- Split bill (29 Dec 2026): 2 hisse, staff collect karta hai; dono paid = bill paid.
CREATE TABLE IF NOT EXISTS bill_splits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  method TEXT CHECK (method IN ('online', 'cash', 'upi', 'card')),
  paid_at TIMESTAMPTZ,
  collected_by_staff_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bill_splits_by_bill ON bill_splits (bill_id);

-- Printing + order-limit settings + print log (29 Dec 2026; idempotent).
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_paper_size TEXT NOT NULL DEFAULT '80';
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_auto_bill BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_auto_kot BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_copies INTEGER NOT NULL DEFAULT 1;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS receipt_header TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_show_logo BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_show_gstin BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_show_table_order BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS print_duplicate_watermark BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS max_bill_prints INTEGER NOT NULL DEFAULT 3;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS max_qty_per_item INTEGER NOT NULL DEFAULT 20;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS max_items_per_order INTEGER NOT NULL DEFAULT 20;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS max_qty_per_order INTEGER NOT NULL DEFAULT 60;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS max_active_orders_per_table INTEGER NOT NULL DEFAULT 10;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS min_order_amount_paise INTEGER;
CREATE TABLE IF NOT EXISTS print_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('bill', 'kot')),
  ref_id UUID NOT NULL,
  print_number INTEGER NOT NULL,
  reason TEXT,
  printed_by_staff_id TEXT,
  printed_by_email TEXT,
  override BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS print_logs_by_ref ON print_logs (kind, ref_id);

-- Table management (malik, 29 Dec 2026): capacity/section/active.
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS capacity INTEGER;
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS section TEXT;
ALTER TABLE dining_tables ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;

-- P0 final completeness (29 Dec 2026; idempotent): variants/add-ons, diet,
-- takeaway token, GST bill number/void/discount/service/packaging/round-off,
-- partial payments, guest calls, audit log, day-close Z, staff PIN.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS fssai TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS packaging_charge_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS round_off_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS discount_staff_limit_percent INTEGER NOT NULL DEFAULT 10;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS service_charge_enabled BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS next_bill_seq INTEGER NOT NULL DEFAULT 1;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS token_seq_date TEXT;
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS token_seq INTEGER NOT NULL DEFAULT 0;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS diet_type TEXT NOT NULL DEFAULT 'veg';
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS variants JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE menu_items ADD COLUMN IF NOT EXISTS addons JSONB NOT NULL DEFAULT '[]'::jsonb;
UPDATE menu_items SET diet_type = 'nonveg' WHERE is_veg = false AND diet_type = 'veg';
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS display_name TEXT;
ALTER TABLE staff_users ADD COLUMN IF NOT EXISTS pin_hash TEXT;
ALTER TABLE table_sessions ALTER COLUMN table_id DROP NOT NULL;
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'dinein';
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS token_number INTEGER;
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS guest_name TEXT;
ALTER TABLE table_sessions ADD COLUMN IF NOT EXISTS guest_phone TEXT;
ALTER TABLE orders ALTER COLUMN table_id DROP NOT NULL;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS order_type TEXT NOT NULL DEFAULT 'dinein';
ALTER TABLE orders ADD COLUMN IF NOT EXISTS token_number INTEGER;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_name TEXT;
ALTER TABLE order_items ADD COLUMN IF NOT EXISTS addons JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS bill_number TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS discount_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS discount_reason TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS discount_by_staff_id TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS discount_approved_by_staff_id TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS service_charge_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS packaging_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS round_off_paise INTEGER NOT NULL DEFAULT 0;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS is_nc BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS void_reason TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS void_by_staff_id TEXT;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS void_at TIMESTAMPTZ;
ALTER TABLE bills ADD COLUMN IF NOT EXISTS refund_method TEXT;
DO $$
BEGIN
  ALTER TABLE bills DROP CONSTRAINT IF EXISTS bills_status_check;
  ALTER TABLE bills ADD CONSTRAINT bills_status_check
    CHECK (status IN ('unpaid', 'paid', 'void'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS bills_number_per_restaurant
  ON bills (restaurant_id, bill_number) WHERE bill_number IS NOT NULL;
CREATE TABLE IF NOT EXISTS bill_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id UUID NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  method TEXT NOT NULL CHECK (method IN ('online', 'cash', 'upi', 'card')),
  collected_by_staff_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bill_payments_by_bill ON bill_payments (bill_id);
CREATE TABLE IF NOT EXISTS guest_calls (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
  table_label TEXT NOT NULL DEFAULT '',
  session_id UUID,
  type TEXT NOT NULL CHECK (type IN ('waiter', 'water', 'bill')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  done_at TIMESTAMPTZ,
  done_by_staff_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS guest_calls_open ON guest_calls (restaurant_id, status);
CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  actor_staff_id TEXT,
  actor_email TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details TEXT,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_by_restaurant ON audit_logs (restaurant_id, created_at DESC);
CREATE TABLE IF NOT EXISTS day_closes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  expected_cash_paise INTEGER NOT NULL,
  counted_cash_paise INTEGER NOT NULL,
  variance_paise INTEGER NOT NULL,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  exceptions JSONB NOT NULL DEFAULT '[]'::jsonb,
  closed_by_staff_id TEXT,
  closed_by_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (restaurant_id, date)
);

-- Dubara-order staff confirmation (Karan, 29 Dec 2026): dusra device order
-- kare to table block nahi — pending request staff ke paas jaati hai.
ALTER TABLE restaurants ADD COLUMN IF NOT EXISTS session_confirm_mode TEXT NOT NULL DEFAULT 'confirm';
CREATE TABLE IF NOT EXISTS pending_order_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  restaurant_id UUID NOT NULL REFERENCES restaurants(id) ON DELETE CASCADE,
  table_id UUID NOT NULL REFERENCES dining_tables(id) ON DELETE CASCADE,
  table_label TEXT NOT NULL DEFAULT '',
  session_id UUID,
  device_token_hash TEXT NOT NULL,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_paise INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'expired')),
  reason TEXT NOT NULL DEFAULT 'occupied' CHECK (reason IN ('occupied', 'bill_pending')),
  client_order_id TEXT,
  order_id UUID,
  decided_by_staff_id TEXT,
  decided_at TIMESTAMPTZ,
  reminder_count INTEGER NOT NULL DEFAULT 0,
  last_reminded_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT (now() + interval '10 minutes'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Ek table par ek hi active request (pending ya approved-hold) — race-proof.
CREATE UNIQUE INDEX IF NOT EXISTS pending_order_one_active_per_table
  ON pending_order_requests (table_id)
  WHERE status = 'pending' OR (status = 'approved' AND order_id IS NULL);
CREATE INDEX IF NOT EXISTS pending_order_by_restaurant
  ON pending_order_requests (restaurant_id, status, created_at);
