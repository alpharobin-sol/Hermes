import { deflateRawSync } from 'zlib';
import { Column, Table } from './report-table';

/**
 * A report table as an Excel workbook (.xlsx), with nothing to install: the workbook's XML parts in a zip, written
 * here. One sheet: a bold header on Hermes's Night fill, frozen as you scroll; dates as dates ("15 Dec 2026"),
 * dollars as dollars, counts with thousands separators; columns sized to what they hold; a signature as a short
 * link to Solscan; and a bold Total row when the table has one. A spreadsheet opens it as it is, with no
 * "possible data loss" bar and no "########" for a date in a narrow column.
 */

// ---------- Zip (stored with deflate, no data descriptors) ----------

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function dosTime(at: Date): { time: number; date: number } {
  return {
    time: (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2),
    date: ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
  };
}

export function zip(files: { name: string; data: Buffer }[], at = new Date()): Buffer {
  const { time, date } = dosTime(at);
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf8');
    const packed = deflateRawSync(file.data);
    const crc = crc32(file.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // names in UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(file.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(time, 12);
    central.writeUInt16LE(date, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(file.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + packed.length;
  }
  const centralSize = centrals.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

// ---------- Sheet ----------

const xml = (text: string) =>
  text
    // Characters XML 1.0 can't carry
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

function columnLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

const EPOCH = Date.UTC(1899, 11, 30);
const serialOfDay = (day: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  return (Date.parse(`${day}T00:00:00Z`) - EPOCH) / 86_400_000;
};
const serialOfTime = (value: unknown): number | null => {
  const at = value instanceof Date ? value.getTime() : Date.parse(String(value));
  return Number.isNaN(at) ? null : (at - EPOCH) / 86_400_000;
};

// Styles, by their index in styles.xml's cellXfs
const S = {
  head: 1,
  headRight: 2,
  date: 3,
  datetime: 4,
  int: 5,
  usd: 6,
  amount: 7,
  text: 8,
  link: 9,
  textRight: 10,
  totalText: 11,
  totalInt: 12,
  totalUsd: 13,
  totalAmount: 14,
  totalTextRight: 15,
} as const;

const NUMERIC = new Set(['int', 'usd', 'amount']);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** What a cell shows, for sizing its column */
function shownLength(column: Column, value: unknown): number {
  if (value == null || value === '') return 0;
  if (typeof value === 'string' && NUMERIC.has(column.kind)) return value.length;
  switch (column.kind) {
    case 'date':
      return 11; // 15 Dec 2026
    case 'datetime':
      return 20; // 15 Dec 2026 14:41:01
    case 'usd':
      return Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).length + 1;
    case 'int':
      return Number(value).toLocaleString('en-US').length;
    case 'amount':
      return Number(value).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 9 }).length;
    case 'tx':
      return 17;
    default:
      return String(value).length;
  }
}

const shortSignature = (sig: string) => (sig.length > 20 ? `${sig.slice(0, 8)}…${sig.slice(-8)}` : sig);

function cellXml(ref: string, column: Column, value: unknown, total: boolean): string {
  const inline = (text: string, style: number) => `<c r="${ref}" s="${style}" t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
  const number = (n: number, style: number) => `<c r="${ref}" s="${style}"><v>${n}</v></c>`;
  if (total) {
    if (value == null || value === '') return `<c r="${ref}" s="${S.totalText}"/>`;
    if (typeof value === 'number' && NUMERIC.has(column.kind)) {
      return number(value, column.kind === 'usd' ? S.totalUsd : column.kind === 'amount' ? S.totalAmount : S.totalInt);
    }
    return inline(String(value), NUMERIC.has(column.kind) ? S.totalTextRight : S.totalText);
  }
  if (value == null || value === '') return `<c r="${ref}" s="${NUMERIC.has(column.kind) ? S.int : S.text}"/>`;
  switch (column.kind) {
    case 'date': {
      const serial = serialOfDay(String(value));
      return serial == null ? inline(String(value), S.text) : number(serial, S.date);
    }
    case 'datetime': {
      const serial = serialOfTime(value);
      return serial == null ? inline(String(value), S.text) : number(serial, S.datetime);
    }
    case 'int':
    case 'usd':
    case 'amount': {
      if (typeof value === 'string' && Number.isNaN(Number(value))) return inline(value, S.textRight);
      return number(Number(value), column.kind === 'usd' ? S.usd : column.kind === 'amount' ? S.amount : S.int);
    }
    case 'tx': {
      const sig = String(value);
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,90}$/.test(sig)) return inline(sig, S.text);
      const shown = shortSignature(sig);
      return `<c r="${ref}" s="${S.link}" t="str"><f>HYPERLINK("https://solscan.io/tx/${sig}","${shown}")</f><v>${xml(shown)}</v></c>`;
    }
    default:
      return inline(String(value), S.text);
  }
}

function sheetXml(table: Table): string {
  const cols = table.columns;
  const all = table.total ? [...table.rows, table.total] : table.rows;
  const widths = cols.map((c) => {
    const longest = Math.max(c.label.length + 2, ...all.map((row) => shownLength(c, row[c.key])));
    return Math.min(64, Math.max(10, longest + 3));
  });
  const last = columnLetter(cols.length - 1);
  const rowCount = 1 + all.length;
  const out: string[] = [];
  out.push(
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>',
    `<dimension ref="A1:${last}${rowCount}"/>`,
    '<sheetViews><sheetView workbookViewId="0" showGridLines="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>',
    '<sheetFormatPr defaultRowHeight="20" customHeight="1"/>',
    `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`,
    '<sheetData>'
  );
  out.push(
    `<row r="1" ht="26" customHeight="1">${cols
      .map((c, i) => `<c r="${columnLetter(i)}1" s="${NUMERIC.has(c.kind) ? S.headRight : S.head}" t="inlineStr"><is><t xml:space="preserve">${xml(c.label)}</t></is></c>`)
      .join('')}</row>`
  );
  table.rows.forEach((row, r) => {
    const n = r + 2;
    out.push(`<row r="${n}" ht="20" customHeight="1">${cols.map((c, i) => cellXml(`${columnLetter(i)}${n}`, c, row[c.key], false)).join('')}</row>`);
  });
  if (table.total) {
    const n = table.rows.length + 2;
    out.push(`<row r="${n}" ht="24" customHeight="1">${cols.map((c, i) => cellXml(`${columnLetter(i)}${n}`, c, table.total![c.key], true)).join('')}</row>`);
  }
  out.push('</sheetData>', '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>', '<pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/>', '</worksheet>');
  return out.join('');
}

// Night for the header (globals.css --background on Night), vellum for the totals, a hairline between rows
const STYLES = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  '<numFmts count="4">',
  '<numFmt numFmtId="164" formatCode="d mmm yyyy"/>',
  '<numFmt numFmtId="165" formatCode="d mmm yyyy hh:mm:ss"/>',
  '<numFmt numFmtId="166" formatCode="&quot;$&quot;#,##0.00"/>',
  '<numFmt numFmtId="167" formatCode="#,##0.00#######"/>',
  '</numFmts>',
  '<fonts count="4">',
  '<font><sz val="11"/><color rgb="FF1C1917"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="11"/><color rgb="FFF5EFE4"/><name val="Calibri"/><family val="2"/></font>',
  '<font><b/><sz val="11"/><color rgb="FF1C1917"/><name val="Calibri"/><family val="2"/></font>',
  '<font><u/><sz val="11"/><color rgb="FF0D7F81"/><name val="Calibri"/><family val="2"/></font>',
  '</fonts>',
  '<fills count="4">',
  '<fill><patternFill patternType="none"/></fill>',
  '<fill><patternFill patternType="gray125"/></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FF1B1814"/><bgColor indexed="64"/></patternFill></fill>',
  '<fill><patternFill patternType="solid"><fgColor rgb="FFF4EEE3"/><bgColor indexed="64"/></patternFill></fill>',
  '</fills>',
  '<borders count="3">',
  '<border><left/><right/><top/><bottom/><diagonal/></border>',
  '<border><left/><right/><top/><bottom style="thin"><color rgb="FFE6DFD3"/></bottom><diagonal/></border>',
  '<border><left/><right/><top style="thin"><color rgb="FF1B1814"/></top><bottom style="thin"><color rgb="FF1B1814"/></bottom><diagonal/></border>',
  '</borders>',
  '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
  '<cellXfs count="16">',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  // 1, 2: the header, text and numbers
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  // 3 to 10: a row's date, time, count, dollars, amount, text, link, a word in a number column
  '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="166" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="167" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  // 11 to 15: the Total row
  '<xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="3" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="166" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="167" fontId="2" fillId="3" borderId="2" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '<xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" indent="1"/></xf>',
  '</cellXfs>',
  '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>',
  '</styleSheet>',
].join('');

/** A sheet name Excel accepts: 31 characters, none of []:*?/\ */
export const sheetName = (name: string) => name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Report';

export function tableXlsx(table: Table, opts: { title?: string; at?: Date } = {}): Buffer {
  const at = opts.at ?? new Date();
  const name = sheetName(table.name);
  const file = (path: string, text: string) => ({ name: path, data: Buffer.from(text, 'utf8') });
  return zip(
    [
      file(
        '[Content_Types].xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>'
      ),
      file(
        '_rels/.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>'
      ),
      file(
        'docProps/core.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xml(opts.title ?? name)}</dc:title><dc:creator>Hermes</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${at.toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>`
      ),
      file(
        'docProps/app.xml',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Hermes</Application></Properties>'
      ),
      file(
        'xl/workbook.xml',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="${xml(name)}" sheetId="1" r:id="rId1"/></sheets></workbook>`
      ),
      file(
        'xl/_rels/workbook.xml.rels',
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'
      ),
      file('xl/styles.xml', STYLES),
      file('xl/worksheets/sheet1.xml', sheetXml(table)),
    ],
    at
  );
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// The month names a person reads in a file name or title, without depending on the server's locale
export const dayLabel = (day: string) => {
  const [y, m, d] = day.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};
