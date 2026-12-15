/**
 * REPORT TABLES
 * The tables a person downloads: the admin's Daily and Transactions exports, and a partner's CSV of /activity and
 * /transactions. One table each, plain column names, a column only when it says something (a Protocol column only
 * when the table holds more than one), nothing above the header row (owner's call, 15 Dec 2026: the "#" lines and
 * the doubled protocol columns "make no sense to anyone reading"). The same table goes out as CSV (tableCsv) or as an
 * Excel workbook (xlsx.ts), where dates show as dates, dollars as dollars and the totals sit in a last row.
 */

export type ColumnKind = 'date' | 'datetime' | 'int' | 'usd' | 'amount' | 'text' | 'tx';

export interface Column {
  key: string;
  label: string;
  kind: ColumnKind;
}

export interface Table {
  /** The sheet's name in Excel, 31 characters at most */
  name: string;
  columns: Column[];
  rows: Record<string, unknown>[];
  /** A last row of totals, in Excel only: a CSV stays one row per record */
  total?: Record<string, unknown>;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-12-15 14:41:01", which spreadsheets read as a time, from an ISO time */
export function plainTime(value: unknown): string {
  if (value == null || value === '') return '';
  const at = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(at.getTime())) return String(value);
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}-${pad(at.getUTCDate())} ${pad(at.getUTCHours())}:${pad(at.getUTCMinutes())}:${pad(at.getUTCSeconds())}`;
}

const csvCell = (value: unknown): string => {
  if (value == null) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  // A cell that starts like a formula is quoted, so a spreadsheet never runs it
  const safe = /^[=+\-@\t\r]/.test(text) && !/^-?\d/.test(text) ? `'${text}` : text;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

function csvValue(column: Column, value: unknown): unknown {
  if (value == null || value === '') return '';
  if (typeof value === 'string' && column.kind !== 'text' && column.kind !== 'tx' && column.kind !== 'date' && column.kind !== 'datetime') return value;
  switch (column.kind) {
    case 'datetime':
      return plainTime(value);
    case 'usd':
      return Number(value).toFixed(2);
    default:
      return value;
  }
}

/** The table as CSV: the header row, then one row per record. No totals, no lines above the header. */
export function tableCsv(table: Table): string {
  const lines = [table.columns.map((c) => csvCell(c.label)).join(',')];
  for (const row of table.rows) lines.push(table.columns.map((c) => csvCell(csvValue(c, row[c.key]))).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

/** A plain CSV for the partner API's other answers (overview, volume, assets, opportunities): keys as the header */
export function plainCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const lines = [columns.join(',')];
  for (const row of rows) lines.push(columns.map((column) => csvCell(row[column])).join(','));
  return `${lines.join('\r\n')}\r\n`;
}

export const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
