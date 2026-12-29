/**
 * Bank/UPI credit-SMS parser for FREE auto-verification (Karan, 29 Dec
 * 2026: "Ise thoda automate kar"). The restaurant's Android phone (the one
 * receiving bank credit SMS for their UPI account) forwards bank SMS to a
 * per-restaurant webhook; a unique amount (+UTR) match against a pending
 * payment claim auto-confirms the bill. Manual UTR verification stays as
 * fallback — SMS is evidence, never the only path.
 *
 * Only CREDIT messages parse. Debits, OTPs and promos return null.
 */

export interface ParsedCreditSms {
  amountPaise: number;
  /** 12-digit UPI reference when the SMS carries one. */
  utr: string | null;
  /** Bank/app guessed from sender id or body keywords. */
  bank: string | null;
}

const DEBIT_WORDS =
  /\b(debited|debit|spent|withdrawn|withdrawal|sent to|paid to|payment of rs|purchase|emi|loan|otp|one time password|verification code|offer|sale|discount|cashback offer|apply now|pre-approved)\b/i;

const CREDIT_WORDS =
  /\b(credited|credit|received|deposited|added to|money received|payment received)\b/i;

/** Sender-id / body hints -> display name. Order matters (specific first). */
const BANK_HINTS: Array<[RegExp, string]> = [
  [/phonepe|phone pe/i, 'PhonePe'],
  [/gpay|google pay/i, 'Google Pay'],
  [/paytm/i, 'Paytm'],
  [/\bsbi\b|state bank/i, 'SBI'],
  [/hdfc/i, 'HDFC Bank'],
  [/icici/i, 'ICICI Bank'],
  [/axis/i, 'Axis Bank'],
  [/kotak/i, 'Kotak'],
  [/pnb|punjab national/i, 'PNB'],
  [/bob|bank of baroda/i, 'Bank of Baroda'],
  [/canara/i, 'Canara Bank'],
  [/union bank/i, 'Union Bank'],
  [/idfc/i, 'IDFC FIRST'],
  [/yes bank/i, 'YES Bank'],
  [/indusind/i, 'IndusInd'],
  [/federal/i, 'Federal Bank'],
];

function parseAmountToPaise(raw: string): number | null {
  const cleaned = raw.replace(/,/g, '').trim();
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value <= 0) return null;
  return Math.round(value * 100);
}

/**
 * Amount patterns seen in Indian bank credit SMS:
 *  "Rs.261.46 credited", "INR 1,250.00 credited to A/c",
 *  "credited with Rs 500", "₹750 received", "Rs.500.00 received via UPI"
 */
const AMOUNT_PATTERNS: RegExp[] = [
  /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)\s*(?:is\s+)?(?:credited|received|deposited|added)/i,
  /(?:credited|received|deposited)(?:\s+with|\s+by)?\s+(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
];

const UTR_PATTERNS: RegExp[] = [
  /\b(?:utr|rrn|ref(?:erence)?(?:\s*(?:no|number|id))?|txn(?:\s*(?:id|no))?|upi\s*ref)\s*[:#-]?\s*(\d{12})\b/i,
  /\bupi\/\w+\/(\d{12})\b/i,
];

export function parseCreditSms(sender: string, body: string): ParsedCreditSms | null {
  const text = `${body ?? ''}`.replace(/\s+/g, ' ').trim();
  if (!text || text.length < 10) return null;
  if (DEBIT_WORDS.test(text)) return null;
  if (!CREDIT_WORDS.test(text)) return null;
  // Balance-only / statement messages are not a fresh credit.
  if (/\b(available balance|bal is|balance is)\b/i.test(text) && !/\bcredited\b/i.test(text)) {
    return null;
  }

  let amountPaise: number | null = null;
  for (const pattern of AMOUNT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      amountPaise = parseAmountToPaise(match[1]);
      if (amountPaise) break;
    }
  }
  if (!amountPaise) return null;

  let utr: string | null = null;
  for (const pattern of UTR_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      utr = match[1];
      break;
    }
  }

  const haystack = `${sender ?? ''} ${text}`;
  const bank = BANK_HINTS.find(([re]) => re.test(haystack))?.[1] ?? null;

  return { amountPaise, utr, bank };
}

/**
 * Redact an SMS body before storing: mask account/card digit runs and
 * phone numbers. Parsed amount/UTR are stored separately; the redacted
 * body is only human evidence for staff.
 */
export function redactSmsBody(body: string): string {
  return `${body ?? ''}`
    .replace(/\b\d{9,18}\b/g, (m) => `••${m.slice(-4)}`)
    .replace(/\b[6-9]\d{9}\b/g, '••phone')
    .slice(0, 500);
}
