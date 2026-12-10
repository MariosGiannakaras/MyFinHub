import {useState} from 'react';
import {counterpartyUsageCount} from '../lib/counterparties';
import {AppTextInput} from './AppTextInput';
import {AppTextarea} from './AppTextarea';
import {AppSelectInput} from './AppSelectInput';
import {Button} from './Button';
import {ConfirmDialog} from './ConfirmDialog';
import {FormError} from './FormError';
import {Surface} from './Surface';
import type {CounterpartyRecord,FinanceData} from '../types';
import './CounterpartyDirectorySettings.css';

export function CounterpartyDirectorySettings({data,onSave,onDelete,onMerge}:{data:FinanceData;onSave:(record:CounterpartyRecord)=>Promise<void>;onDelete?:(id:string)=>Promise<void>;onMerge?:(sourceId:string,targetId:string)=>Promise<void>}){
 const [editingId,setEditingId]=useState<string|null>(null),[kind,setKind]=useState<CounterpartyRecord['kind']>('merchant');
 const [name,setName]=useState(''),[aliases,setAliases]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [deleteTarget,setDeleteTarget]=useState<CounterpartyRecord|null>(null);
 const [mergeSource,setMergeSource]=useState('');
 const [mergeTarget,setMergeTarget]=useState('');
 const [mergeConfirm,setMergeConfirm]=useState(false);
 const records=data.state.counterparties??[];
 const clear=()=>{setEditingId(null);setName('');setAliases('');setKind('merchant');setError('')};
 const edit=(row:CounterpartyRecord)=>{setEditingId(row.id);setKind(row.kind);setName(row.displayName);setAliases((row.aliases??[]).join('\n'));setError('')};
 const save=async()=>{
   if(busy)return;
   const original=editingId?records.find(row=>row.id===editingId):undefined;
   if(editingId&&!original){setError('Η ταυτότητα έχει αλλάξει. Ανανέωσε τα στοιχεία.');return}
   const now=new Date().toISOString();
   const record:CounterpartyRecord={
     id:original?.id??('cp-'+crypto.randomUUID()),kind:original?.kind??kind,
     displayName:name,aliases:aliases.split('\n').map(x=>x.trim()).filter(Boolean),
     createdAt:original?.createdAt??now,updatedAt:now,
   };
   setBusy(true);setError('');
   try{await onSave(record);clear()}catch(reason){setError(reason instanceof Error?reason.message:'Η αλλαγή δεν επιβεβαιώθηκε.')}finally{setBusy(false)}
 };
 const confirmDelete=async()=>{
   if(!deleteTarget||!onDelete||busy)return;
   setBusy(true);setError('');
   try{await onDelete(deleteTarget.id);if(editingId===deleteTarget.id)clear();setDeleteTarget(null)}
   catch(reason){setError(reason instanceof Error?reason.message:'Η διαγραφή δεν επιβεβαιώθηκε.');setDeleteTarget(null)}
   finally{setBusy(false)}
 };
 const sourceRecord=records.find(row=>row.id===mergeSource);
 const mergeTargets=sourceRecord?records.filter(row=>row.kind===sourceRecord.kind&&row.id!==sourceRecord.id):[];
 const confirmMerge=async()=>{
   if(!onMerge||!sourceRecord||!mergeTarget||busy)return;
   setBusy(true);setError('');
   try{await onMerge(sourceRecord.id,mergeTarget);setMergeSource('');setMergeTarget('');setMergeConfirm(false)}
   catch(reason){setError(reason instanceof Error?reason.message:'Η συγχώνευση δεν επιβεβαιώθηκε.');setMergeConfirm(false)}
   finally{setBusy(false)}
 };
 const hasSameKindPair=['merchant','beneficiary'].some(k=>records.filter(r=>r.kind===k).length>=2);
 return <Surface as="section" variant="raised" className="panel counterparty-directory">
  <div><h3>Έμποροι και δικαιούχοι</h3><p>Προαιρετικές δικές σου ταυτότητες. Οι παλιές συναλλαγές και σημειώσεις παραμένουν αμετάβλητες.</p></div>
  {records.length?<ul className="counterparty-directory-list">{records.map(row=>{const used=counterpartyUsageCount(data,row.id);return <li key={row.id}><span><strong>{row.displayName}</strong><small>{row.kind==='merchant'?'Έμπορος':'Δικαιούχος'}{used>0?` · ${used} κινήσεις`:' · χωρίς συνδέσεις'}</small></span><div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}><Button type="button" variant="secondary" disabled={busy} aria-label={'Επεξεργασία '+row.displayName} onClick={()=>edit(row)}>Επεξεργασία</Button>{onDelete&&used===0?<Button type="button" variant="danger" disabled={busy} aria-label={'Διαγραφή '+row.displayName} onClick={()=>setDeleteTarget(row)}>Διαγραφή</Button>:null}</div></li>})}</ul>:<p>Δεν έχουν καταχωριστεί ταυτότητες.</p>}
  <div className="counterparty-directory-form" role="group" aria-label={editingId?'Επεξεργασία αντισυμβαλλομένου':'Νέος αντισυμβαλλόμενος'}>
    <label><span>Τύπος</span><AppSelectInput value={kind} disabled={busy||Boolean(editingId)} aria-label="Τύπος αντισυμβαλλομένου" onChange={event=>setKind(event.target.value as CounterpartyRecord['kind'])}><option value="merchant">Έμπορος</option><option value="beneficiary">Δικαιούχος</option></AppSelectInput></label>
    <label><span>Όνομα</span><AppTextInput value={name} maxLength={120} disabled={busy} aria-label="Όνομα αντισυμβαλλομένου" onChange={event=>setName(event.target.value)}/></label>
    <label className="counterparty-alias-field"><span>Εναλλακτικές ονομασίες · μία ανά γραμμή</span><AppTextarea value={aliases} rows={2} maxLength={1935} disabled={busy} aria-label="Εναλλακτικές ονομασίες αντισυμβαλλομένου" onChange={event=>setAliases(event.target.value)}/></label>
  </div>
  {error?<FormError id="counterparty-directory-error">{error}</FormError>:null}
  <div className="counterparty-directory-actions"><Button type="button" variant="primary" disabled={busy||name.trim().length<2} onClick={()=>void save()}>{editingId?'Αποθήκευση ονόματος':'Προσθήκη ταυτότητας'}</Button>{editingId?<Button type="button" variant="secondary" disabled={busy} onClick={clear}>Ακύρωση επεξεργασίας</Button>:null}</div>
  {onMerge&&hasSameKindPair?<details style={{marginTop:10}}><summary style={{cursor:'pointer',fontSize:'.85rem',fontWeight:650}}>Συγχώνευση διπλότυπων ταυτοτήτων</summary><div className="counterparty-directory-form" style={{marginTop:8}}><label><span>Προς κατάργηση</span><AppSelectInput aria-label="Ταυτότητα προς κατάργηση" value={mergeSource} disabled={busy} onChange={e=>{const id=e.target.value;setMergeSource(id);const src=records.find(r=>r.id===id);const firstTarget=src?records.find(r=>r.kind===src.kind&&r.id!==src.id)?.id??'':'';setMergeTarget(firstTarget)}}><option value="">Διάλεξε ταυτότητα</option>{records.filter(r=>records.some(o=>o.kind===r.kind&&o.id!==r.id)).map(r=><option key={r.id} value={r.id}>{r.displayName} ({r.kind==='merchant'?'Έμπορος':'Δικαιούχος'})</option>)}</AppSelectInput></label><label><span>Διατήρηση σε</span><AppSelectInput aria-label="Ταυτότητα προορισμού" value={mergeTarget} disabled={busy||!sourceRecord} onChange={e=>setMergeTarget(e.target.value)}><option value="">Διάλεξε προορισμό</option>{mergeTargets.map(r=><option key={r.id} value={r.id}>{r.displayName}</option>)}</AppSelectInput></label><div style={{display:'flex',alignItems:'end'}}><Button type="button" variant="secondary" disabled={busy||!sourceRecord||!mergeTarget} onClick={()=>setMergeConfirm(true)}>Συγχώνευση</Button></div></div></details>:null}
  <ConfirmDialog open={Boolean(deleteTarget)} title={`Οριστική διαγραφή «${deleteTarget?.displayName??''}»;`} description="Η ταυτότητα δεν συνδέεται με καμία κίνηση και θα διαγραφεί οριστικά." confirmLabel="Διαγραφή" tone="destructive" busy={busy} onConfirm={()=>void confirmDelete()} onCancel={()=>{if(!busy)setDeleteTarget(null)}}/>
  <ConfirmDialog open={mergeConfirm} title="Συγχώνευση αντισυμβαλλομένων;" description={`Όλες οι συνδεδεμένες κινήσεις και εναλλακτικές ονομασίες της «${sourceRecord?.displayName??''}» θα μεταφερθούν στην «${records.find(r=>r.id===mergeTarget)?.displayName??''}».`} confirmLabel="Συγχώνευση" busy={busy} onConfirm={()=>void confirmMerge()} onCancel={()=>{if(!busy)setMergeConfirm(false)}}/>
 </Surface>;
}
