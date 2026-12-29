import { CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '../hooks/useModalFocus';
import { dateOnlyToUtcDate, isValidDateOnly, monthOnlyToUtcDate } from '../lib/dateOnly';
import { calendarFocusDate, calendarGrid } from '../lib/calendarControl';
import { localDateString } from '../lib/localDate';
import { availableReportingMonth } from '../lib/reportingPeriod';
import { IconButton } from './IconButton';

type ChangeLike={target:{value:string}};
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'|'readOnly'|'type'|'min'|'max'> & {value:string;onChange:(event:ChangeLike)=>void;min?:string;max?:string;displayFormat?:'short'|'numeric'};
const greekDate=new Intl.DateTimeFormat('el-GR',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'});
const compactGreekDate=new Intl.DateTimeFormat('el-GR',{day:'numeric',month:'numeric',year:'numeric',timeZone:'UTC'});
const greekMonth=new Intl.DateTimeFormat('el-GR',{month:'long',year:'numeric',timeZone:'UTC'});
const greekLong=new Intl.DateTimeFormat('el-GR',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
function human(value:string,displayFormat:'short'|'numeric'){const parsed=dateOnlyToUtcDate(value);return parsed?(displayFormat==='numeric'?compactGreekDate:greekDate).format(parsed):'Επίλεξε ημερομηνία'}
function boundedDate(value:string,min?:string,max?:string){if(min&&value<min)return min;if(max&&value>max)return max;return value}

export function AppDateInput({value,onChange,disabled=false,min,max,displayFormat='short','aria-label':ariaLabel,className='',...inputProps}:Props){
 const today=localDateString();const safeMin=isValidDateOnly(min)?min:undefined;const safeMax=isValidDateOnly(max)?max:undefined;const preferredDate=boundedDate(isValidDateOnly(value)?value:today,safeMin,safeMax);const [open,setOpen]=useState(false);const active=open&&!disabled;const [month,setMonth]=useState(()=>preferredDate.slice(0,7));const [focusedDate,setFocusedDate]=useState<string|null>(preferredDate);const id=useId();const dialogId=`owned-date-${id.replace(/:/g,'')}`;const ref=useModalFocus<HTMLElement>(active,'.owned-calendar-grid [tabindex="0"]',()=>setOpen(false));
 useEffect(()=>{if(disabled)setOpen(false)},[disabled]);
 useEffect(()=>{if(open){const candidate=boundedDate(isValidDateOnly(value)?value:localDateString(),safeMin,safeMax);setMonth(candidate.slice(0,7));setFocusedDate(candidate)}},[open,value,safeMin,safeMax]);
 const cells=useMemo(()=>calendarGrid(month,safeMin,safeMax),[month,safeMin,safeMax]);
 // The calendar is one composite keyboard stop; moving focus never commits a date.
 const tabDate=(cells.find(cell=>!cell.disabled&&cell.iso===focusedDate)??cells.find(cell=>!cell.disabled&&cell.inMonth)??cells.find(cell=>!cell.disabled))?.iso??null;
 const openPicker=()=>{if(disabled)return;setMonth(preferredDate.slice(0,7));setFocusedDate(preferredDate);setOpen(true)};
 const close=()=>setOpen(false);const choose=(next:string)=>{if(disabled||!isValidDateOnly(next)||(safeMin&&next<safeMin)||(safeMax&&next>safeMax))return;onChange({target:{value:next}});close()};
 const previousMonth=availableReportingMonth(month,-1),nextMonth=availableReportingMonth(month,1);
 const shiftMonth=(next:string|null)=>{if(next){setMonth(next);setFocusedDate(preferredDate.slice(0,7)===next?preferredDate:null)}};
 const moveFocus=(event:KeyboardEvent<HTMLElement>,from:string)=>{const delta=event.key==='ArrowLeft'?-1:event.key==='ArrowRight'?1:event.key==='ArrowUp'?-7:event.key==='ArrowDown'?7:0;if(!delta)return;event.preventDefault();const next=calendarFocusDate(from,delta);if(!next)return;if((safeMin&&next<safeMin)||(safeMax&&next>safeMax))return;const nextMonth=next.slice(0,7);if(nextMonth!==month)setMonth(nextMonth);setFocusedDate(next);requestAnimationFrame(()=>ref.current?.querySelector<HTMLButtonElement>(`[data-date="${next}"]:not(:disabled)`)?.focus())};
 const portal=active&&typeof document!=='undefined'?createPortal(<div className="owned-popover-backdrop" onMouseDown={close}><section ref={ref} id={dialogId} className="owned-popover owned-date-popover surface-raised" role="dialog" aria-modal="true" aria-label={ariaLabel||'Επιλογή ημερομηνίας'} tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><header><IconButton type="button" aria-label="Προηγούμενος μήνας" title="Προηγούμενος μήνας" disabled={!previousMonth} onClick={()=>shiftMonth(previousMonth)}><ChevronLeft size={18}/></IconButton><b aria-live="polite" aria-atomic="true">{greekMonth.format(monthOnlyToUtcDate(month)!)}</b><div><IconButton type="button" aria-label="Επόμενος μήνας" title="Επόμενος μήνας" disabled={!nextMonth} onClick={()=>shiftMonth(nextMonth)}><ChevronRight size={18}/></IconButton><IconButton type="button" aria-label="Κλείσιμο ημερολογίου" title="Κλείσιμο ημερολογίου" onClick={close}><X size={17}/></IconButton></div></header><div className="owned-weekdays" aria-hidden="true">{['Δε','Τρ','Τε','Πε','Πα','Σα','Κυ'].map(day=><span key={day}>{day}</span>)}</div><div className="owned-calendar-grid" role="grid" aria-label={ariaLabel||'Ημερολόγιο'}>{Array.from({length:Math.ceil(cells.length/7)},(_,week)=><div className="owned-calendar-row" role="row" key={week}>{cells.slice(week*7,week*7+7).map((cell,index)=><button type="button" role="gridcell" data-date={cell.iso??undefined} data-today={cell.iso===today?'true':undefined} className={`${cell.inMonth?'':'outside'} ${cell.iso&&cell.iso===value?'selected':''}`.trim()} aria-selected={cell.iso!==null&&cell.iso===value} tabIndex={!cell.disabled&&cell.iso===tabDate?0:-1} onFocus={()=>{if(cell.iso&&!cell.disabled)setFocusedDate(cell.iso)}} aria-label={cell.iso?greekLong.format(cell.date):'Εκτός υποστηριζόμενου ημερολογίου'} disabled={cell.disabled} key={cell.iso??'unavailable-'+index} onClick={()=>{if(cell.iso)choose(cell.iso)}} onKeyDown={event=>{if(cell.iso)moveFocus(event,cell.iso)}}>{cell.iso?cell.date.getUTCDate():null}</button>)}</div>)}</div></section></div>,document.body):null;
 return <><span className={`owned-input-shell owned-date-shell ${className}`.trim()}><input {...inputProps} className="app-control owned-input" readOnly disabled={disabled} value={human(value,displayFormat)} aria-label={ariaLabel} role="combobox" aria-haspopup="dialog" aria-expanded={active} aria-controls={active?dialogId:undefined} onClick={openPicker} onKeyDown={event=>{if(disabled)return;if(['Enter',' ','ArrowDown'].includes(event.key)){event.preventDefault();openPicker()}}}/><CalendarDays size={16} aria-hidden="true"/></span>{portal}</>;
}
