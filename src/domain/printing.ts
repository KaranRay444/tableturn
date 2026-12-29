import type { Restaurant } from './types';

/**
 * Printing + order-limit settings (Karan, 29 Dec 2026): malik/admin edit
 * karta hai, owner bhi dekh/badhal sakta hai. Defaults yahan ek jagah —
 * purani rows/fixtures me field na ho to yahi lagega.
 */
export const PRINTING_DEFAULTS = {
  printPaperSize: '80' as const,
  printAutoBill: false,
  printAutoKot: false,
  printCopies: 1,
  receiptHeader: null as string | null,
  printShowLogo: true,
  printShowGstin: true,
  printShowTableOrder: true,
  printDuplicateWatermark: true,
  maxBillPrints: 3,
  maxQtyPerItem: 20,
  maxItemsPerOrder: 20,
  maxQtyPerOrder: 60,
  maxActiveOrdersPerTable: 10,
  minOrderAmountPaise: null as number | null,
};

export interface PrintingSettings {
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
}

export function printingSettingsOf(r: Partial<Restaurant>): PrintingSettings {
  return {
    printPaperSize: r.printPaperSize ?? PRINTING_DEFAULTS.printPaperSize,
    printAutoBill: r.printAutoBill ?? PRINTING_DEFAULTS.printAutoBill,
    printAutoKot: r.printAutoKot ?? PRINTING_DEFAULTS.printAutoKot,
    printCopies: r.printCopies ?? PRINTING_DEFAULTS.printCopies,
    receiptHeader: r.receiptHeader ?? null,
    printShowLogo: r.printShowLogo ?? true,
    printShowGstin: r.printShowGstin ?? true,
    printShowTableOrder: r.printShowTableOrder ?? true,
    printDuplicateWatermark: r.printDuplicateWatermark ?? true,
    maxBillPrints: r.maxBillPrints ?? PRINTING_DEFAULTS.maxBillPrints,
    maxQtyPerItem: r.maxQtyPerItem ?? PRINTING_DEFAULTS.maxQtyPerItem,
    maxItemsPerOrder: r.maxItemsPerOrder ?? PRINTING_DEFAULTS.maxItemsPerOrder,
    maxQtyPerOrder: r.maxQtyPerOrder ?? PRINTING_DEFAULTS.maxQtyPerOrder,
    maxActiveOrdersPerTable:
      r.maxActiveOrdersPerTable ?? PRINTING_DEFAULTS.maxActiveOrdersPerTable,
    minOrderAmountPaise: r.minOrderAmountPaise ?? null,
  };
}

/** Reprint reasons (2nd print se mandatory). */
export const REPRINT_REASONS = [
  'Customer ne manga',
  'Printer jam / print kharab',
  'Bill kho gaya',
  'Other',
] as const;
