import type { DietType } from './types';

/** Item note preset chips — guest + waiter dono jagah, KOT par bade aksharo me. */
export const NOTE_CHIPS = [
  'Kam mirchi',
  'Zyada mirchi',
  'Jain (no onion-garlic)',
  'No onion',
  'No garlic',
  'Kam tel',
  'Bina dhania',
  'Less spicy',
] as const;

export function dietOf(item: { dietType?: DietType | null; isVeg?: boolean }): DietType {
  if (item.dietType === 'veg' || item.dietType === 'nonveg' || item.dietType === 'egg') {
    return item.dietType;
  }
  return item.isVeg === false ? 'nonveg' : 'veg';
}

export interface CsvMenuRow {
  line: number;
  name: string;
  category: string;
  pricePaise: number;
  dietType: DietType;
  description: string | null;
}

export interface CsvMenuParse {
  rows: CsvMenuRow[];
  errors: Array<{ line: number; message: string }>;
}

export const MENU_CSV_TEMPLATE =
  'name,category,price,diet,description\n' +
  'Paneer Butter Masala,Main,249,veg,Creamy tomato gravy\n' +
  'Chicken Biryani,Main,279,nonveg,Dum cooked\n' +
  'Egg Curry,Main,199,egg,Home style\n' +
  'Butter Naan,Breads,49,veg,\n';

/** Chhota CSV parser: quotes, commas inside quotes, CRLF — sab handle. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 1; } else inQuotes = false;
      } else cell += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) rows.push(row);
  return rows;
}

/**
 * Menu CSV import validation (malik). Header: name,category,price,diet,description
 * price rupees me (249 ya 249.50), diet veg/nonveg/egg (khali = veg).
 * Galat line error list me jaati hai, sahi lines import hoti hain.
 */
export function parseMenuCsv(text: string): CsvMenuParse {
  const table = parseCsv(text);
  const rows: CsvMenuRow[] = [];
  const errors: CsvMenuParse['errors'] = [];
  if (!table.length) return { rows, errors: [{ line: 1, message: 'CSV khali hai' }] };
  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = (names: string[]) => header.findIndex((h) => names.includes(h));
  const iName = col(['name', 'item', 'item name']);
  const iCat = col(['category', 'cat']);
  const iPrice = col(['price', 'rate', 'amount']);
  const iDiet = col(['diet', 'veg', 'type']);
  const iDesc = col(['description', 'desc']);
  if (iName < 0 || iPrice < 0) {
    return { rows, errors: [{ line: 1, message: 'Header me name aur price column zaroor chahiye — template dekho' }] };
  }
  for (let r = 1; r < table.length; r += 1) {
    const line = r + 1;
    const cells = table[r];
    const name = (cells[iName] ?? '').trim();
    if (!name) { errors.push({ line, message: 'Name khali hai' }); continue; }
    if (name.length > 120) { errors.push({ line, message: 'Name bahut lamba hai (max 120)' }); continue; }
    const priceRaw = (cells[iPrice] ?? '').replace(/[₹,\s]/g, '');
    const price = Number(priceRaw);
    if (!Number.isFinite(price) || price < 0 || price > 100000) {
      errors.push({ line, message: `Price sahi nahi hai: "${cells[iPrice] ?? ''}"` });
      continue;
    }
    const dietRaw = iDiet >= 0 ? (cells[iDiet] ?? '').trim().toLowerCase() : '';
    let dietType: DietType = 'veg';
    if (['nonveg', 'non-veg', 'non veg', 'nv'].includes(dietRaw)) dietType = 'nonveg';
    else if (dietRaw === 'egg') dietType = 'egg';
    else if (dietRaw && !['veg', 'v', ''].includes(dietRaw)) {
      errors.push({ line, message: `Diet "${dietRaw}" samajh nahi aaya — veg/nonveg/egg likho` });
      continue;
    }
    rows.push({
      line,
      name,
      category: (iCat >= 0 ? (cells[iCat] ?? '').trim() : '') || 'Main',
      pricePaise: Math.round(price * 100),
      dietType,
      description: iDesc >= 0 ? (cells[iDesc] ?? '').trim() || null : null,
    });
  }
  return { rows, errors };
}
