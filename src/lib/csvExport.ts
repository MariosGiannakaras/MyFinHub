export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const safe = /^(?:\s*[=+\-@]|[\t\r\n])/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface TransactionCsvRow {
  date: string;
  typeLabel: string;
  title: string;
  category: string;
  subcategory?: string;
  counterparty?: string;
  accounts: string;
  amount: number;
  sourceLabel: string;
}

export const transactionExportHeaders = [
  'Ημερομηνία', 'Τύπος', 'Περιγραφή', 'Κατηγορία', 'Υποκατηγορία',
  'Αντισυμβαλλόμενος', 'Λογαριασμός', 'Ποσό', 'Πηγή',
] as const;

export function transactionExportCells(row: TransactionCsvRow): readonly (string | number)[] {
  if (!Number.isFinite(row.amount)) throw new Error('Μη έγκυρο ποσό στη συναλλαγή.');
  return [row.date, row.typeLabel, row.title, row.category, row.subcategory ?? '',
    row.counterparty ?? '', row.accounts, row.amount, row.sourceLabel];
}

export function buildTransactionsCsv(rows: readonly TransactionCsvRow[]): string {
  const lines = [
    transactionExportHeaders.map(escapeCsvCell).join(','),
    ...rows.map(row => transactionExportCells(row).map(value =>
      typeof value === 'number' ? value.toFixed(2) : escapeCsvCell(value)).join(',')),
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function downloadCsv(filename: string, csv: string): void {
  downloadTransactionBlob(filename, new Blob([csv], { type: 'text/csv;charset=utf-8' }));
}

export function downloadTransactionBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  try {
    document.body.appendChild(anchor);
    anchor.click();
  } finally {
    anchor.remove();
    // Let browsers finish consuming the download URL before releasing it.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
