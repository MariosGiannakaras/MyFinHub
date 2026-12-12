import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { buildTransactionsCsv, type TransactionCsvRow } from '../src/lib/csvExport.js';
import { buildTransactionsTxt, buildTransactionsXlsx } from '../src/lib/transactionExport.js';

const row: TransactionCsvRow = {date:'2026-08-20',typeLabel:'Έξοδο',title:'=HYPERLINK("x") & <καφές>\tπρωί\nβράδυ',category:'Άλλο',subcategory:'Δοκιμή',counterparty:'@όνομα',accounts:'Τράπεζα',amount:-12.34,sourceLabel:'Ιστορικό'};
const second = {...row, title:'  Ελληνικά _x0041_ \u0001', amount:1234.5};
function storedZipParts(buffer: ArrayBuffer) {
  const bytes = Buffer.from(buffer), result = new Map<string,string>();
  let pos = 0;
  while (bytes.readUInt32LE(pos) === 0x04034b50) {
    expect(bytes.readUInt16LE(pos+8)).toBe(0);
    const length = bytes.readUInt32LE(pos+18), nameLength = bytes.readUInt16LE(pos+26), extraLength = bytes.readUInt16LE(pos+28);
    const name = bytes.toString('utf8',pos+30,pos+30+nameLength);
    const start = pos+30+nameLength+extraLength;
    const content = bytes.subarray(start,start+length);
    // Verify each stored member's checksum independently of the writer.
    let crc = 0xffffffff;
    for (const byte of content) {
      crc ^= byte;
      for(let bit=0;bit<8;bit++) crc = crc&1 ? (crc>>>1)^0xedb88320 : crc>>>1;
    }
    expect(bytes.readUInt32LE(pos+14)).toBe((crc^0xffffffff)>>>0);
    result.set(name,content.toString('utf8'));pos=start+length;
  }
  const eocd = bytes.length-22;
  expect(bytes.readUInt32LE(eocd)).toBe(0x06054b50);
  expect(bytes.readUInt16LE(eocd+10)).toBe(result.size);
  expect(bytes.readUInt32LE(eocd+16)).toBe(pos);
  for (const [name,content] of result) {
    expect(bytes.readUInt32LE(pos)).toBe(0x02014b50);
    expect(bytes.readUInt32LE(pos+24)).toBe(Buffer.byteLength(content));
    const nameLength=bytes.readUInt16LE(pos+28);
    expect(bytes.toString('utf8',pos+46,pos+46+nameLength)).toBe(name);
    expect(bytes.readUInt32LE(bytes.readUInt32LE(pos+42))).toBe(0x04034b50);
    pos+=46+nameLength+bytes.readUInt16LE(pos+30)+bytes.readUInt16LE(pos+32);
  }
  expect(pos).toBe(eocd);
  return result;
}

describe('transaction exports',()=>{
  it('creates valid stored OOXML members with explicit text, numerical amounts and no formulas or external parts',()=>{
    const parts=storedZipParts(buildTransactionsXlsx([row,second]));
    expect([...parts.keys()]).toEqual(['[Content_Types].xml','_rels/.rels','xl/workbook.xml','xl/_rels/workbook.xml.rels','xl/styles.xml','xl/worksheets/sheet1.xml']);
    const sheet=parts.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('dimension ref="A1:I3"');
    expect(sheet).toContain('<c r="H2" s="1"><v>-12.34</v></c>');
    expect(sheet).toContain('<c r="H3" s="1"><v>1234.50</v></c>');
    expect(sheet).toContain('<c r="C2" t="inlineStr"><is><t xml:space="preserve">=HYPERLINK("x") &amp; &lt;καφές&gt;');
    expect(sheet).toContain('_x005F_x0041_ _x0001_');
    expect(sheet).not.toMatch(/<f[ >]|<hyperlink[ >]/);
    expect(parts.get('xl/workbook.xml')).toContain('name="Συναλλαγές"');
  });
  it('preserves Greek and signed numeric amounts in TXT, escaping multiline cells and formula-like text',()=>{
    const txt=buildTransactionsTxt([row,second]);
    expect(txt.startsWith('\uFEFFΗμερομηνία\t')).toBe(true);
    expect(txt.split('\r\n')).toHaveLength(3);
    expect(txt).toContain("'=HYPERLINK");
    expect(txt).toContain('\\tπρωί\\nβράδυ');
    expect(txt).toContain("\t'@όνομα\t");
    expect(txt).toContain('\t-12.34\t');
    expect(txt).toContain('\t1234.50\t');
    expect(buildTransactionsCsv([row])).toContain(',-12.34,');
  });
  it('fails closed on invalid amounts in every format and supports an empty workbook',()=>{
    for(const build of [buildTransactionsCsv,buildTransactionsTxt,buildTransactionsXlsx]){
      expect(()=>build([{...row,amount:Infinity}])).toThrow(/ποσό/);
    }
    expect(storedZipParts(buildTransactionsXlsx([])).get('xl/worksheets/sheet1.xml')).toContain('A1:I1');
    expect(()=>buildTransactionsXlsx([{...row,title:'a'.repeat(32768)}])).toThrow(/Excel/);
  });
  it('uses the entire filtered ledger, a lazy local exporter and rechecks privacy after loading',()=>{
    const page=readFileSync('src/pages/TransactionsPage.tsx','utf8');
    expect(page).toContain("await import('../lib/transactionExport')");
    expect(page).toContain('const exportRows=rows.map');
    expect(page).toContain('if(privacyRef.current)downloadTransactions(');
    expect(page).toContain('const exportAvailable=privacyVisible&&rows.length>0&&deferred===stripAccents(query)');
    expect(page).toContain('disabled={!exportAvailable}');
    expect(page).toContain('exportOpen&&exportAvailable?');
    expect(page).toContain('void exportTransactions(format)');
    expect(page).toContain('if(!exportAvailable)setExportOpen(false)');
    expect(page).toContain('aria-label="Μορφή εξαγωγής συναλλαγών"');
    expect(page).toContain('privacyRef.current=false');
  });
});
