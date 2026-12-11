import { buildTransactionsCsv, downloadCsv, downloadTransactionBlob, transactionExportCells, transactionExportHeaders, type TransactionCsvRow } from './csvExport.js';

export type TransactionExportFormat = 'csv' | 'xlsx' | 'txt';

function txtCell(value: string | number): string {
  if (typeof value === 'number') return value.toFixed(2);
  // One physical line per transaction; preserve embedded delimiters visibly.
  const escaped = value.replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
  // TXT may also be opened as a tab-separated spreadsheet.
  return /^(?:\s*[=+\-@]|[\t\r\n])/.test(value) ? "'" + escaped : escaped;
}

export function buildTransactionsTxt(rows: readonly TransactionCsvRow[]): string {
  return '\uFEFF' + [transactionExportHeaders.map(txtCell).join('\t'),
    ...rows.map(row => transactionExportCells(row).map(txtCell).join('\t'))].join('\r\n');
}

// Deliberately small, dependency-free OOXML writer: one worksheet, inline
// strings (never formulas), numeric amounts, no links/macros/external parts.
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';

function xmlText(value: string): string {
  if (value.length > 32767) throw new Error('Η περιγραφή υπερβαίνει το όριο κελιού Excel.');
  // Escape literal OOXML escape markers before encoding XML-invalid controls.
  return value.replace(/_x[0-9a-fA-F]{4}_/g, match => '_x005F_' + match.slice(1))
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\r]/g,
      char => '_x' + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + '_')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function sheetRow(values: readonly (string | number)[], row: number): string {
  return '<row r="' + row + '">' + values.map((value, index) => {
    const ref = String.fromCharCode(65 + index) + row;
    return typeof value === 'number'
      ? '<c r="' + ref + '" s="1"><v>' + value.toFixed(2) + '</v></c>'
      : '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + xmlText(value) + '</t></is></c>';
  }).join('') + '</row>';
}

// ZIP method 0 (stored). OOXML package members are UTF-8 XML; no filesystem
// access, compression dependency, or data descriptors. All paths are fixed.
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipStored(files: readonly (readonly [string, string])[]): ArrayBuffer {
  const encoder = new TextEncoder();
  const entries = files.map(([name, content]) => {
    const path = encoder.encode(name), bytes = encoder.encode(content);
    return {path, bytes, crc: crc32(bytes)};
  });
  const localSize = entries.reduce((sum, entry) => sum + 30 + entry.path.length + entry.bytes.length, 0);
  const centralSize = entries.reduce((sum, entry) => sum + 46 + entry.path.length, 0);
  const size = localSize + centralSize + 22;
  if (size > 0xffffffff) throw new Error('Το αρχείο Excel είναι υπερβολικά μεγάλο.');
  const buffer = new ArrayBuffer(size), out = new Uint8Array(buffer), view = new DataView(buffer);
  let local = 0, central = localSize;
  const u16 = (offset: number, value: number) => view.setUint16(offset, value, true);
  const u32 = (offset: number, value: number) => view.setUint32(offset, value, true);
  for (const entry of entries) {
    const {path, bytes, crc} = entry;
    u32(local, 0x04034b50); u16(local + 4, 20); u16(local + 12, 33);
    u32(local + 14, crc); u32(local + 18, bytes.length); u32(local + 22, bytes.length);
    u16(local + 26, path.length);
    out.set(path, local + 30); out.set(bytes, local + 30 + path.length);
    u32(central, 0x02014b50); u16(central + 4, 20); u16(central + 6, 20);
    u16(central + 14, 33); u32(central + 16, crc);
    u32(central + 20, bytes.length); u32(central + 24, bytes.length);
    u16(central + 28, path.length); u32(central + 42, local);
    out.set(path, central + 46);
    local += 30 + path.length + bytes.length; central += 46 + path.length;
  }
  u32(central, 0x06054b50); u16(central + 8, entries.length); u16(central + 10, entries.length);
  u32(central + 12, centralSize); u32(central + 16, localSize);
  return buffer;
}

export function buildTransactionsXlsx(rows: readonly TransactionCsvRow[]): ArrayBuffer {
  if (rows.length >= 1048576) throw new Error('Υπέρβαση ορίου γραμμών Excel.');
  const worksheet = XML + '<worksheet xmlns="' + SHEET_NS + '"><dimension ref="A1:I' + (rows.length + 1) + '"/><sheetData>' +
    sheetRow(transactionExportHeaders, 1) + rows.map((row, index) => sheetRow(transactionExportCells(row), index + 2)).join('') +
    '</sheetData></worksheet>';
  return zipStored([
    ['[Content_Types].xml', XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', XML + '<Relationships xmlns="' + PKG_REL_NS + '"><Relationship Id="rId1" Type="' + REL_NS + '/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', XML + '<workbook xmlns="' + SHEET_NS + '" xmlns:r="' + REL_NS + '"><sheets><sheet name="Συναλλαγές" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', XML + '<Relationships xmlns="' + PKG_REL_NS + '"><Relationship Id="rId1" Type="' + REL_NS + '/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="' + REL_NS + '/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', XML + '<styleSheet xmlns="' + SHEET_NS + '"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="2" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', worksheet],
  ]);
}

export function downloadTransactions(filename: string, format: TransactionExportFormat, rows: readonly TransactionCsvRow[]): void {
  if (format === 'csv') { downloadCsv(filename + '.csv', buildTransactionsCsv(rows)); return; }
  const blob = format === 'xlsx'
    ? new Blob([buildTransactionsXlsx(rows)], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'})
    : new Blob([buildTransactionsTxt(rows)], {type: 'text/plain;charset=utf-8'});
  downloadTransactionBlob(filename + '.' + format, blob);
}
