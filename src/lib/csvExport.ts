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

export function buildTransactionsCsv(rows: readonly TransactionCsvRow[]): string {
  const header = [
    'Ημερομηνία',
    'Τύπος',
    'Περιγραφή',
    'Κατηγορία',
    'Υποκατηγορία',
    'Αντισυμβαλλόμενος',
    'Λογαριασμός',
    'Ποσό',
    'Πηγή',
  ];
  const lines = [
    header.map(escapeCsvCell).join(','),
    ...rows.map((row) => [
      row.date,
      row.typeLabel,
      row.title,
      row.category,
      row.subcategory ?? '',
      row.counterparty ?? '',
      row.accounts,
      row.amount,
      row.sourceLabel,
    ].map((value,index)=>{
      if(index!==7)return escapeCsvCell(value);
      if(!Number.isFinite(row.amount))throw new Error('Μη έγκυρο ποσό στη συναλλαγή.');
      return row.amount.toFixed(2);
    }).join(',')),
  ];
  return `\uFEFF${lines.join('\r\n')}`;
}

export function downloadCsv(filename: string, csv: string): void {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
