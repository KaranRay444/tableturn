import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * Onboarding guide PDF, generated in-app from docs/TableTurn-Onboarding-Guide.md
 * (29 Dec 2026). Binary PDF repo me snapshot-push nahi hota (UTF-8 only),
 * isliye guide ka source MD repo me hai aur PDF request par banta hai —
 * koi dependency nahi, chhota sa PDF writer (Helvetica, A4).
 * Routes owner/admin-gated hain; ye module sirf bytes banata hai.
 */

let cached: { mtimeKey: string; pdf: Buffer } | null = null;

function guideMarkdown(): string {
  // src/guide.ts (tsx dev) aur dist/guide.js (production) dono se ../docs.
  return readFileSync(join(__dirname, '..', 'docs', 'TableTurn-Onboarding-Guide.md'), 'utf8');
}

/** WinAnsi-safe text: rupee/emoji/Devanagari ko padhne layak ASCII me badlo. */
function sanitize(text: string): string {
  return text
    .replace(/₹/g, 'Rs. ')
    .replace(/[—–]/g, '-')
    .replace(/→/g, '->')
    .replace(/✓/g, '[ok]')
    .replace(/×/g, 'x')
    .replace(/·/g, '-')
    .replace(/…/g, '...')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    // Hindi shabd (guide me kuchh hi hain) — Helvetica me Devanagari nahi
    // chhapta, isliye hata do; aas-paas ka Hinglish matlab saaf rehta hai.
    .replace(/[\u0900-\u097F]+/g, '')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

interface Line { text: string; size: number; bold: boolean; gapBefore: number }

function markdownLines(md: string): Line[] {
  const out: Line[] = [];
  let inCode = false;
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd();
    if (line.trim().startsWith('```')) { inCode = !inCode; continue; }
    if (!line.trim()) continue;
    if (/^---+$/.test(line.trim())) continue;
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      out.push({
        text: sanitize(heading[2].replace(/\*\*/g, '')),
        size: level === 1 ? 19 : level === 2 ? 14.5 : 12,
        bold: true,
        gapBefore: level === 1 ? 0 : 14,
      });
      continue;
    }
    // Table rows: cells ko " | " se jodo, separator row chhodo.
    let text = line.trim();
    if (/^\|[\s:|-]+\|$/.test(text)) continue;
    if (text.startsWith('|')) {
      text = text.replace(/^\||\|$/g, '').split('|').map((c) => c.trim()).join('  |  ');
    }
    text = text
      .replace(/^>\s?/, '')
      .replace(/^[-*]\s+/, '- ')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
    const clean = sanitize(text);
    if (clean) out.push({ text: clean, size: inCode ? 9 : 10.5, bold: false, gapBefore: 2 });
  }
  return out;
}

function wrap(text: string, size: number): string[] {
  // Helvetica average char width ~0.5 * size; A4 usable width 595-96=499pt.
  const maxChars = Math.max(24, Math.floor(499 / (size * 0.5)));
  const words = text.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (current && (current + ' ' + word).length > maxChars) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
    while (current.length > maxChars) {
      lines.push(current.slice(0, maxChars));
      current = current.slice(maxChars);
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function escapePdf(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildGuidePdf(md: string): Buffer {
  const lines = markdownLines(md);
  // Pages: array of content-stream strings.
  const pages: string[] = [];
  let ops: string[] = [];
  let y = 842 - 54;
  const newPage = () => { pages.push(ops.join('\n')); ops = []; y = 842 - 54; };
  for (const line of lines) {
    const wrapped = wrap(line.text, line.size);
    const lineHeight = line.size * 1.35;
    if (y - line.gapBefore - lineHeight * wrapped.length < 54 && ops.length) newPage();
    else y -= line.gapBefore;
    for (const part of wrapped) {
      if (y - lineHeight < 54) newPage();
      y -= lineHeight;
      ops.push(
        `BT /${line.bold ? 'F2' : 'F1'} ${line.size} Tf 48 ${y.toFixed(1)} Td (${escapePdf(part)}) Tj ET`,
      );
    }
  }
  if (ops.length || !pages.length) pages.push(ops.join('\n'));

  // Assemble PDF objects with correct xref offsets.
  const objects: string[] = [];
  const pageIds: number[] = [];
  // 1 catalog, 2 pages, 3 font regular, 4 font bold, then page/content pairs.
  pages.forEach((content, i) => {
    const pageId = 5 + i * 2;
    pageIds.push(pageId);
    objects[pageId] =
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] ` +
      `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] =
      `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`;
  });
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (let i = 1; i < objects.length; i += 1) {
    offsets[i] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${i} 0 obj\n${objects[i]}\nendobj\n`;
  }
  const xrefAt = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let i = 1; i < objects.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefAt}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

export function guidePdf(): Buffer {
  const md = guideMarkdown();
  const key = `${md.length}:${md.slice(0, 64)}`;
  if (!cached || cached.mtimeKey !== key) {
    cached = { mtimeKey: key, pdf: buildGuidePdf(md) };
  }
  return cached.pdf;
}

export function sendGuidePdf(res: import('express').Response): void {
  const pdf = guidePdf();
  res
    .status(200)
    .type('application/pdf')
    .set('Content-Disposition', 'attachment; filename="TableTurn-Onboarding-Guide.pdf"')
    .set('Content-Length', String(pdf.length))
    .set('Cache-Control', 'private, no-store')
    .send(pdf);
}
