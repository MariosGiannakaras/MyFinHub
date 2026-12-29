import { calendarMonthRange, isValidDateOnly, isValidMonthOnly, parseMonthOnly } from './dateOnly.js';

export function localMonthKey(date=new Date()){
  return `${String(date.getFullYear()).padStart(4,'0')}-${String(date.getMonth()+1).padStart(2,'0')}`;
}

export function availableReportingMonth(month:string,delta:number):string|null{
  const parsed=parseMonthOnly(month);
  if(!parsed||!Number.isSafeInteger(delta))return null;
  const absoluteMonth=parsed.year*12+(parsed.month-1)+delta;
  const year=Math.floor(absoluteMonth/12);
  const rawMonth=((absoluteMonth%12)+12)%12+1;
  if(year<1||year>9999)return null;
  return String(year).padStart(4,'0')+'-'+String(rawMonth).padStart(2,'0');
}

export function shiftReportingMonth(month:string,delta:number){
  if(!isValidMonthOnly(month)||!Number.isSafeInteger(delta))throw new Error(`Invalid reporting month: ${month}`);
  const shifted=availableReportingMonth(month,delta);
  if(!shifted)throw new Error(`Reporting month is out of range: ${month}`);
  return shifted;
}

export function reportingPeriodEndDate(month:string,asOf:string){
  if(!isValidMonthOnly(month)||!isValidDateOnly(asOf))throw new Error(`Invalid reporting period: ${month} / ${asOf}`);
  return month===asOf.slice(0,7)?asOf:calendarMonthRange(month).end;
}

export function canAdvanceReportingMonth(month:string,maxMonth:string){
  if(!isValidMonthOnly(month)||!isValidMonthOnly(maxMonth))return false;
  return month<maxMonth;
}
