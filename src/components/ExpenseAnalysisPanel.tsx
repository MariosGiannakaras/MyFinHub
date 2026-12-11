import { useMemo, useRef, useState } from 'react';
import './ExpenseAnalysisPanel.css';
import { AppSelectInput } from './AppSelectInput';
import { Button } from './Button';
import { Surface } from './Surface';
import { FormError } from './FormError';
import { expenseAnalysis } from '../lib/expenseAnalysis';
import { money, shortDate } from '../lib/format';
import { userErrorMessage } from '../lib/userMessage';
import { financeWriteDefinitelyRejected } from '../lib/financeWriteOutcome';
import type { ExpenseAnalysisEdit, ExpenseClass, FinanceData } from '../types';

const classes:Record<ExpenseClass,string>={needs:'Ανάγκες',wants:'Επιθυμίες',unclassified:'Χωρίς ταξινόμηση'};
const choices=Object.entries(classes).map(([id,label])=><option key={id} value={id}>{label}</option>);
const choice=(value:string):ExpenseClass|undefined=>value==='needs'||value==='wants'||value==='unclassified'?value:undefined;

export function ExpenseAnalysisPanel({data,month,asOf,privacyVisible,onEdit}:{data:FinanceData;month:string;asOf:string;privacyVisible:boolean;onEdit:(edit:ExpenseAnalysisEdit)=>Promise<void>}){
  const analysis=useMemo(()=>expenseAnalysis(data,month,asOf),[data,month,asOf]);
  const [expanded,setExpanded]=useState(false);
  const [limit,setLimit]=useState(12);
  const [identityId,setIdentityId]=useState('');
  const [busy,setBusy]=useState(false);
  const [uncertain,setUncertain]=useState(false);
  const [error,setError]=useState('');
  const pending=useRef(false);
  const identities=data.state.settings.categoryIdentities??{};
  const selectedIdentity=identities[identityId];
  const defaults=data.state.settings.expenseAnalysis?.categoryDefaults??{};
  const categoryChoices=useMemo(()=>Object.values(identities).filter(row=>row.kind==='expense').sort((a,b)=>a.label.localeCompare(b.label,'el')),[identities]);
  const visibleRows=useMemo(()=>expanded&&privacyVisible?[...analysis.allocations].sort((a,b)=>b.date.localeCompare(a.date)||a.sourceId.localeCompare(b.sourceId)||(a.partId??'').localeCompare(b.partId??'')).slice(0,limit):[],[expanded,privacyVisible,analysis,limit]);
  const amount=(value:number)=>privacyVisible?money.format(value):'•••••• €';
  const ratio=(value:number|null)=>!privacyVisible?'•••%':value===null?'Χωρίς θετικά έσοδα':(value*100).toLocaleString('el-GR',{maximumFractionDigits:1})+'% των εσόδων';
  const submit=async(edit:ExpenseAnalysisEdit)=>{
    if(pending.current||uncertain||!privacyVisible)return;
    pending.current=true;setBusy(true);setError('');
    try{await onEdit(edit)}
    catch(cause){
      if(!financeWriteDefinitelyRejected(cause)){setUncertain(true);setError('Η αποθήκευση της ταξινόμησης δεν επιβεβαιώθηκε. Επαναφόρτωσε την εφαρμογή πριν συνεχίσεις.')}
      else setError(userErrorMessage(cause,'Η ταξινόμηση δεν αποθηκεύτηκε. Φόρτωσε ξανά τα στοιχεία.'))
    }finally{pending.current=false;setBusy(false)}
  };
  return <Surface as="section" variant="flat" className="panel" aria-label="Ανάλυση αναγκών και επιθυμιών" data-expense-analysis>
    <div className="panel-head"><div><span>Ανάγκες και επιθυμίες</span><small>Πραγματικά έξοδα της περιόδου μετά τις επιστροφές · χωρίς προβλέψεις ή υποχρεωτικούς στόχους.</small></div></div>
    <dl className="financial-position-grid">
      {analysis.rows.map(row=><div key={row.classification}><dt>{classes[row.classification]}</dt><dd data-expense-class={row.classification}>{amount(row.amount)}</dd><dd><small>{ratio(row.incomeRatio)}</small></dd></div>)}
      <div><dt>Αποταμίευση · χωριστή ροή</dt><dd data-expense-class="saving">{amount(analysis.saving)}</dd><dd><small>{ratio(analysis.savingRatio)}</small></dd></div>
    </dl>
    <p className="logic-note compact">Καθαρές δαπάνες: {amount(analysis.netExpense)}. Οι επιστροφές χωρίς ρητή ταξινόμηση παραμένουν στο μη ταξινομημένο μέρος και μπορεί να το μειώσουν κάτω από το μηδέν.</p>
    <details open={expanded} onToggle={event=>setExpanded(event.currentTarget.open)}>
      <summary>Ταξινόμηση κατηγοριών και κινήσεων</summary>
      {!privacyVisible?<p className="empty-state">Εμφάνισε τα ποσά για να διαχειριστείς την ταξινόμηση.</p>:expanded?<div aria-busy={busy} inert={busy}>
        <div className="form-grid">
          <label><span>Κατηγορία / υποκατηγορία</span><AppSelectInput value={identityId} onChange={event=>setIdentityId(event.target.value)} aria-label="Κατηγορία αναγκών και επιθυμιών" wrapSelectedLabel>
            <option value="">Επιλογή κατηγορίας</option>{categoryChoices.map(row=><option key={row.id} value={row.id}>{row.parentId?(identities[row.parentId]?.label??'')+' › '+row.label:row.label}</option>)}
          </AppSelectInput></label>
          {selectedIdentity?<label><span>Προεπιλογή κατηγορίας</span><AppSelectInput aria-label="Προεπιλογή αναγκών και επιθυμιών" disabled={busy||uncertain} value={defaults[identityId]??''} onChange={event=>void submit({kind:'category',identityId,expected:defaults[identityId],classification:choice(event.target.value)})}><option value="">Χωρίς προεπιλογή</option>{choices}</AppSelectInput></label>:null}
        </div>
        <p className="logic-note compact">Οι προεπιλογές ισχύουν για την αναλυτική προβολή, όχι για τις λογιστικές εγγραφές. Ρητή ταξινόμηση κίνησης ή μέρους υπερισχύει. Για επιστροφή επίλεξε τάξη μόνο εφόσον γνωρίζεις την αρχική δαπάνη.</p>
        <div className="settings-list expense-analysis-list">{visibleRows.map((row,index)=><div key={JSON.stringify([row.sourceId,row.partId,row.fingerprint,index])} data-expense-source={row.sourceId}>
          <div><b>{row.category}{row.subcategory?' › '+row.subcategory:''}</b><small>{shortDate(row.date)} · {row.cents<0?'Επιστροφή · ':''}{amount(row.cents/100)} · {classes[row.classification]}</small><small>{row.partLabel?row.partLabel+' · ':''}{row.note}</small></div>
          <AppSelectInput wrapSelectedLabel aria-label={`Ταξινόμηση ${row.category} ${shortDate(row.date)} · ${row.partLabel||row.note||'Κίνηση'}`} disabled={busy||uncertain||!row.editable} value={row.explicit??''} onChange={event=>void submit({kind:'allocation',month,asOf,sourceId:row.sourceId,partId:row.partId,fingerprint:row.fingerprint,expected:row.explicit,classification:choice(event.target.value)})}>
            <option value="">Αυτόματη (μόνο προεπιλογή)</option>{choices}
          </AppSelectInput>
        </div>)}</div>
        {analysis.allocations.length>visibleRows.length?<Button type="button" variant="secondary" onClick={()=>setLimit(count=>count+12)}>Περισσότερες κινήσεις</Button>:null}
      </div>:null}
    </details>
    {error?<FormError id="expense-analysis-error">{error}</FormError>:null}
  </Surface>;
}
