export interface ImportRow {
  email: string;
  fullName?: string;
  phone?: string;
  tags?: string[];
}

/** Tách CSV (dấu phẩy hoặc chấm phẩy, có ngoặc kép "a, b" và "" để thoát). */
export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HEADERS: Record<keyof ImportRow, RegExp> = {
  email: /^(e-?mail|thư)$/i,
  fullName: /^(name|full ?name|họ tên|họ và tên|tên)$/i,
  phone: /^(phone|sđt|số điện thoại|điện thoại)$/i,
  tags: /^(tags?|nhãn)$/i,
};

/**
 * CSV → dòng nhập danh bạ. Có dòng tiêu đề (email, tên, sđt, nhãn — tiếng Việt hoặc Anh) thì theo tiêu đề;
 * không có thì cột nào chứa email là email, cột sau là tên. Nhãn cách nhau bằng "|" hoặc ",".
 * Trả về dòng hợp lệ (bỏ trùng email) + số dòng bị bỏ.
 */
export function toImportRows(text: string): { rows: ImportRow[]; skipped: number } {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], skipped: 0 };
  const head = table[0].map((h) => h.trim());
  const col: Partial<Record<keyof ImportRow, number>> = {};
  for (const key of Object.keys(HEADERS) as (keyof ImportRow)[]) {
    const i = head.findIndex((h) => HEADERS[key].test(h));
    if (i >= 0) col[key] = i;
  }
  const hasHeader = col.email !== undefined;
  const body = hasHeader ? table.slice(1) : table;
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const r of body) {
    const emailIdx = hasHeader ? col.email! : r.findIndex((c) => EMAIL.test(c.trim()));
    const email = (r[emailIdx] ?? '').trim().toLowerCase();
    if (!EMAIL.test(email) || seen.has(email)) {
      skipped++;
      continue;
    }
    seen.add(email);
    const at = (k: keyof ImportRow) => (col[k] !== undefined ? r[col[k]!]?.trim() : undefined);
    const fullName = (hasHeader ? at('fullName') : r[emailIdx + 1]?.trim())?.slice(0, 255);
    const rawPhone = at('phone');
    // SĐT sai định dạng: bỏ SĐT chứ không bỏ cả dòng
    const phone = rawPhone && /^[0-9+().\s-]{6,20}$/.test(rawPhone) ? rawPhone : undefined;
    const tags = at('tags')
      ?.split(/[|,]/)
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 20);
    rows.push({
      email,
      ...(fullName ? { fullName } : {}),
      ...(phone ? { phone } : {}),
      ...(tags?.length ? { tags } : {}),
    });
  }
  return { rows, skipped };
}
