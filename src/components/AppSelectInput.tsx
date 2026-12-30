import { Check, ChevronDown, X } from 'lucide-react';
import { Children, isValidElement, useEffect, useId, useMemo, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocus } from '../hooks/useModalFocus';
import { IconButton } from './IconButton';

type OptionProps={value?:string;disabled?:boolean;children?:ReactNode;'data-option-level'?:string;'data-trigger-label'?:string};
type ChangeLike={target:{value:string}};
type OwnedOption={value:string;label:string;triggerLabel:string;disabled:boolean;level?:string};
type AppSelectDensity='default'|'compact';
type Props=Omit<InputHTMLAttributes<HTMLInputElement>,'value'|'onChange'|'children'|'readOnly'|'type'> & {value:string;onChange:(event:ChangeLike)=>void;children:ReactNode;density?:AppSelectDensity;wrapSelectedLabel?:boolean};

function optionText(value:ReactNode){return typeof value==='string'||typeof value==='number'?String(value):Children.toArray(value).map(child=>typeof child==='string'||typeof child==='number'?String(child):'').join('');}

export function AppSelectInput({value,onChange,children,disabled=false,density='default',wrapSelectedLabel=false,'aria-label':ariaLabel,className='',...inputProps}:Props){
  const [open,setOpen]=useState(false);const [focusedValue,setFocusedValue]=useState<string|null>(null);const active=open&&!disabled;const id=useId().replace(/:/g,'');const dialogId=`owned-select-${id}`;const listboxId=`${dialogId}-listbox`;const ref=useModalFocus<HTMLElement>(active,'[role="option"][tabindex="0"]',()=>setOpen(false));
  useEffect(()=>{if(disabled)setOpen(false)},[disabled]);
  const options=useMemo<OwnedOption[]>(()=>Children.toArray(children).flatMap(child=>{if(!isValidElement(child)||child.type!=='option')return[];const element=child as ReactElement<OptionProps>;const label=optionText(element.props.children);return [{value:String(element.props.value??label),label,triggerLabel:element.props['data-trigger-label']??label,disabled:Boolean(element.props.disabled),level:element.props['data-option-level']}]}),[children]);
  const selected=options.find(option=>option.value===value);
  // Focus and committed selection are independent; only one enabled option is in Tab order.
  const tabOption=options.find(option=>!option.disabled&&option.value===focusedValue)??options.find(option=>!option.disabled&&option.value===value)??options.find(option=>!option.disabled);
  const openPicker=()=>{if(disabled)return;setFocusedValue(value);setOpen(true)};
  const close=()=>setOpen(false);const choose=(next:string)=>{if(disabled)return;const option=options.find(item=>item.value===next);if(!option||option.disabled)return;onChange({target:{value:next}});close()};
  const move=(event:KeyboardEvent<HTMLElement>)=>{if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;event.preventDefault();const nodes=[...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)')];if(!nodes.length)return;const current=nodes.indexOf(document.activeElement as HTMLButtonElement);const next=event.key==='Home'?0:event.key==='End'?nodes.length-1:event.key==='ArrowDown'?Math.min(nodes.length-1,Math.max(0,current+1)):Math.max(0,current<0?nodes.length-1:current-1);nodes[next]?.focus()};
  const portal=active&&typeof document!=='undefined'?createPortal(<div className="owned-popover-backdrop" onMouseDown={close}><section ref={ref} id={dialogId} className="owned-popover owned-select-popover surface-raised" role="dialog" aria-modal="true" aria-label={ariaLabel||'Επιλογή'} tabIndex={-1} onMouseDown={event=>event.stopPropagation()}><header><b>{ariaLabel||'Επιλογή'}</b><IconButton type="button" aria-label="Κλείσιμο επιλογών" title="Κλείσιμο επιλογών" onClick={close}><X size={17}/></IconButton></header><div id={listboxId} className="owned-option-list" role="listbox" aria-label={ariaLabel||'Επιλογές'} onKeyDown={move}>{options.map((option,index)=><button id={`${listboxId}-option-${index}`} type="button" role="option" aria-selected={option.value===value} tabIndex={option===tabOption?0:-1} onFocus={()=>setFocusedValue(option.value)} disabled={option.disabled} data-option-level={option.level} key={option.value} onClick={()=>choose(option.value)}><span>{option.label}</span>{option.value===value?<Check size={16}/>:null}</button>)}</div></section></div>,document.body):null;
  return <><span className={`owned-input-shell owned-select-shell ${className}`.trim()} data-density={density} data-wrap-selected={wrapSelectedLabel||undefined}><input {...inputProps} id={inputProps.id||`${dialogId}-trigger`} className="app-control owned-input" readOnly disabled={disabled} value={selected?.triggerLabel??''} role="combobox" aria-haspopup="dialog" aria-expanded={active} aria-controls={active?dialogId:undefined} aria-label={ariaLabel} onClick={openPicker} onKeyDown={event=>{if(disabled)return;if(['Enter',' ','ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();openPicker()}}}/>{wrapSelectedLabel?<span className="owned-select-wrapped-label app-control" aria-hidden="true">{selected?.triggerLabel??''}</span>:null}<ChevronDown size={16} aria-hidden="true"/></span>{portal}</>;
}
