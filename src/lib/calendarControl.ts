import { addCalendarDays, isValidDateOnly, monthOnlyToUtcDate } from './dateOnly.js';

// Keep 42 positions, including unavailable days outside the supported years,
// without inventing selectable dates or changing weekday alignment.
function supportedUtcDate(date:Date):string|null{
  if(!Number.isFinite(date.getTime()))return null;
  const value=date.toISOString().slice(0,10);
  return isValidDateOnly(value)?value:null;
}

export function calendarFocusDate(from:string,delta:number):string|null{
  if(!isValidDateOnly(from)||!Number.isSafeInteger(delta))return null;
  const next=addCalendarDays(from,delta);
  return isValidDateOnly(next)?next:null;
}

export function calendarGrid(month:string,min?:string,max?:string){
  const monthStart=monthOnlyToUtcDate(month);
  if(!monthStart)return [];
  const first=new Date(monthStart);
  first.setUTCDate(first.getUTCDate()-(first.getUTCDay()+6)%7);
  return Array.from({length:42},(_,index)=>{
    const date=new Date(first);
    date.setUTCDate(first.getUTCDate()+index);
    const iso=supportedUtcDate(date);
    return {iso,date,inMonth:iso?.slice(0,7)===month,disabled:!iso||Boolean((min&&iso<min)||(max&&iso>max))};
  });
}
