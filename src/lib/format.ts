// The masked initial view does not need a currency formatter. Preserve the
// exact bound Intl format method and initialize its immutable owner on demand.
let moneyFormatter: Intl.NumberFormat | undefined;
export const money = {
  get format(): Intl.NumberFormat['format'] {
    return (moneyFormatter ??= new Intl.NumberFormat('el-GR', { style: 'currency', currency: 'EUR' })).format;
  },
};


// A ledger date is a calendar label, independent of the host time zone.
let shortDateFormatter: Intl.DateTimeFormat | undefined;
export function shortDate(date: string) {
  return (shortDateFormatter ??= new Intl.DateTimeFormat('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' })).format(new Date(`${date}T12:00:00Z`));
}

export function cleanNote(note = '') {
  const marker = 'Comment:\n';
  if (note.includes(marker)) return note.split(marker).slice(1).join(marker).replace(/\nReply:\n/g, '\n').trim();
  return note.replace(/\[Threaded comment\][\s\S]*?Comment:\n/i, '').trim();
}


// Fixed Greek UTC labels: construct each ICU formatter only on first use,
// rather than on every Dashboard row or local rerender. No finance data cached.
let shortDayFormatter: Intl.DateTimeFormat | undefined;
let monthLabelFormatter: Intl.DateTimeFormat | undefined;
let shortDayWithYearFormatter: Intl.DateTimeFormat | undefined;

export function formatShortDay(date: string) {
  return (shortDayFormatter ??= new Intl.DateTimeFormat('el-GR', { day: 'numeric', month: 'short', timeZone: 'UTC' })).format(new Date(`${date}T12:00:00Z`)).replace('.', '');
}

export function formatMonthLabel(month: string) {
  return (monthLabelFormatter ??= new Intl.DateTimeFormat('el-GR', { month: 'short', timeZone: 'UTC' })).format(new Date(`${month}-01T12:00:00Z`)).replace('.', '');
}

export function formatShortDayWithYear(date: string) {
  return (shortDayWithYearFormatter ??= new Intl.DateTimeFormat('el-GR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })).format(new Date(`${date}T12:00:00Z`)).replace('.', '');
}
