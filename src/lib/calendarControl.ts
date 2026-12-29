import { availableCalendarDays, calendarDateInMonth, calendarMonthRange, dateOnlyToUtcDate, isValidDateOnly, monthOnlyToUtcDate } from './dateOnly.js';
import { availableReportingMonth } from './reportingPeriod.js';

// Keep 42 positions, including unavailable days outside the supported years,
// without inventing selectable dates or changing weekday alignment.
function supportedUtcDate(date:Date):string|null{
  if(!Number.isFinite(date.getTime()))return null;
  const value=date.toISOString().slice(0,10);
  return isValidDateOnly(value)?value:null;
}

const firstSupportedDate='0001-01-01';
const lastSupportedDate='9999-12-31';

function monthIntersectsBounds(month:string,min:string,max:string){
  const range=calendarMonthRange(month);
  return min<=max&&range.start<=max&&range.end>=min;
}

export function calendarAdjacentMonth(month:string,delta:number,min=firstSupportedDate,max=lastSupportedDate){
  const candidate=availableReportingMonth(month,delta);
  return candidate&&monthIntersectsBounds(candidate,min,max)?candidate:null;
}

// Undefined means an unrelated key; null means a recognized movement has
// reached the allowed boundary. The selected value is never changed here.
export function calendarFocusDate(from:string,key:string,{shiftKey=false,min=firstSupportedDate,max=lastSupportedDate}:{shiftKey?:boolean;min?:string;max?:string}={}):string|null|undefined{
  const delta=key==='ArrowLeft'?-1:key==='ArrowRight'?1:key==='ArrowUp'?-7:key==='ArrowDown'?7:0;
  if(!delta&&!['Home','End','PageUp','PageDown'].includes(key))return undefined;
  const date=dateOnlyToUtcDate(from);
  if(!date||from<min||from>max)return null;
  let next:string|null;
  if(delta)next=availableCalendarDays(from,delta);
  else if(key==='Home'||key==='End'){
    const weekday=(date.getUTCDay()+6)%7;
    // The displayed Greek calendar starts on Monday; clamp a partial week
    // to the nearest enabled endpoint without inventing a date.
    next=availableCalendarDays(from,key==='Home'?-weekday:6-weekday)??(key==='Home'?firstSupportedDate:lastSupportedDate);
    next=next<min?min:next>max?max:next;
  }else{
    const offset=(key==='PageUp'?-1:1)*(shiftKey?12:1);
    next=calendarDateInMonth(from,date.getUTCDate(),offset);
    if(!next||!monthIntersectsBounds(next.slice(0,7),min,max))return null;
    next=next<min?min:next>max?max:next;
  }
  return next&&next>=min&&next<=max?next:null;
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
