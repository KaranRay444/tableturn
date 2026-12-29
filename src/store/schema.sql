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
