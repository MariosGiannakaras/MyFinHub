import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { categoryPath } from '../lib/categories';
import { money } from '../lib/format';
import { eventKindLabel } from '../lib/ui';
import type { SplitPart } from '../types';
import { Button } from './Button';

export function TransactionSplitDetails({parts,privacyVisible=true,renderRow}:{parts:SplitPart[];privacyVisible?:boolean;renderRow?:(disclosure:ReactNode,details:ReactNode)=>ReactNode}){
  const [open,setOpen]=useState(false);
  const contentId=useId();
  useEffect(()=>setOpen(false),[parts]);
  if(parts.length<2)return renderRow?<>{renderRow(null,null)}</>:null;
  const toggle=<Button type="button" variant="ghost" className="transaction-split-toggle" aria-expanded={open} aria-controls={open?contentId:undefined} onClick={()=>setOpen(value=>!value)}>
      <span>{parts.length} μέρη</span><small>{open?'Απόκρυψη':'Προβολή ανάλυσης'}</small><ChevronDown size={14} aria-hidden="true" style={{transform:open?'rotate(180deg)':undefined}}/>
    </Button>;
  const details=open?<div id={contentId} className="transaction-split-details" aria-label="Ανάλυση διαχωρισμένης αγοράς">
      {parts.map((part,index)=><span className="transaction-split-part" key={part.id||`${part.category}-${index}`}>
        <span>{part.label?.trim()||categoryPath(part.category,part.subcategory)}</span>
        <small>{categoryPath(part.category,part.subcategory)}{part.kind&&part.kind!=='expense'? ` · ${eventKindLabel(part.kind==='saving'?'saving_cash_offset':part.kind)}`:''}</small>
        <b>{privacyVisible?money.format(part.amount):'•••••• €'}</b>
      </span>)}
    </div>:null;
  const disclosure=<div className={`transaction-split-disclosure${open?' is-open':''}`}>{toggle}{renderRow?null:details}</div>;
  return renderRow?<>{renderRow(disclosure,details)}</>:disclosure;
}
