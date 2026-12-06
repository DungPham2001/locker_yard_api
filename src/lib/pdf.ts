import { unaccent } from './util';

/**
 * PDF dạng bảng tối giản (font Courier chuẩn, khổ A4 ngang). Font chuẩn của PDF không có chữ Việt có dấu,
 * nên nội dung được bỏ dấu. Muốn có dấu cần nhúng font TTF (thêm thư viện như pdfkit).
 */
export function buildPdf(title: string, columns: string[], rows: (string | number | null)[][]): Buffer {
  const ascii = (s: unknown) => unaccent(String(s ?? '')).replace(/[^\x20-\x7e]/g, '?').replace(/([()\\])/g, '\\$1');
  const maxChars = 120;
  const widths = columns.map((c, i) => Math.min(30, Math.max(ascii(c).length, ...rows.map((r) => ascii(r[i]).length))));
  const fmt = (cells: unknown[]) => cells.map((c, i) => ascii(c).slice(0, widths[i]).padEnd(widths[i])).join(' | ').slice(0, maxChars);
  const lines = [ascii(title), '', fmt(columns), '-'.repeat(Math.min(maxChars, fmt(columns).length)), ...rows.map(fmt)];
  const perPage = 48;
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += perPage) pages.push(lines.slice(i, i + perPage));

  const objs: string[] = [];
  const add = (s: string) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(''); // Pages, điền sau
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>');
  const pageIds: number[] = [];
  for (const p of pages) {
    const stream = 'BT /F1 8 Tf 10 TL 30 560 Td ' + p.map((l) => `(${l}) Tj T*`).join(' ') + ' ET';
    const cid = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    pageIds.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents ${cid} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`));
  }
  objs[1] = `<< /Type /Pages /Kids [${pageIds.map((i) => `${i} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let out = '%PDF-1.4\n'; const offs: number[] = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

export function toCsv(columns: { key: string; label: string }[], rows: Record<string, unknown>[]): string {
  const esc = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return '﻿' + [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(r[c.key])).join(','))].join('\r\n');
}
