import { effectiveLegacySemantics, effectiveLegacyTransactions, isLegacyPayAndSave, monthlyFlow } from './domain.js';
import type { FinanceData, FinanceEvent, SavingSource } from '../types.js';

type SavingsHistoryRow = {
  id:string;
  date:string;
  amount:number;
  source:SavingSource;
  note:string;
  fromAccountId?:string;
  toAccountId?:string;
  origin:'legacy'|'event';
};

const payAndSavePattern=/\bpay\s*(?:&\s*)?save\b/i;

export const SAVING_SOURCE_LABELS:Record<SavingSource,string>={
  pay_and_save:'Pay & Save',
  manual_transfer:'Μεταφορά στην αποταμίευση',
  cash_offset:'Σύνθετη αποταμίευση',
};

const LEGACY_MECHANISM_NOTES:Record<SavingSource,string[]>={
  pay_and_save:['Pay & Save'],
  manual_transfer:['Μεταφορά στην άκρη','Μεταφορά στην αποταμίευση'],
  cash_offset:['Σύνθετη αποταμίευση','Σύνθετη αποταμίευση με μετρητά'],
};

const mechanismOnlyNote=(source:SavingSource,note:string)=>LEGACY_MECHANISM_NOTES[source].some(label=>label.localeCompare(note.trim(),'el',{sensitivity:'base'})===0);

export function savingsHistoryPresentation(row:Pick<SavingsHistoryRow,'source'|'note'>){
  const sourceLabel=SAVING_SOURCE_LABELS[row.source];
  const note=row.note.trim();
  const hasUserNote=Boolean(note&&!mechanismOnlyNote(row.source,note));
  return {primary:hasUserNote?note:sourceLabel,sourceLabel,hasUserNote};
}

function savingSourceForEvent(event:FinanceEvent):SavingSource{
  if(event.savingSource)return event.savingSource;
  if(payAndSavePattern.test(event.note||''))return 'pay_and_save';
  if(/μεταφορ/i.test(event.note||''))return 'manual_transfer';
  return 'cash_offset';
}

function savingsHistory(data:FinanceData,month?:string):SavingsHistoryRow[]{
  const prefix=month?`${month}-`:'';
  const legacy=effectiveLegacyTransactions(data).filter(tx=>(!month||tx.date.startsWith(prefix))&&isLegacyPayAndSave(tx)&&effectiveLegacySemantics(data,tx).kind==='saving_cash_offset').map(tx=>({id:tx.id,date:tx.date,amount:tx.amount,source:'pay_and_save' as const,note:tx.note||'Pay & Save',fromAccountId:tx.fromAccountId,toAccountId:tx.toAccountId,origin:'legacy' as const}));
  const events=(data.state.events??[]).filter(event=>event.kind==='saving_cash_offset'&&(!month||event.date.startsWith(prefix))).map(event=>({id:event.id,date:event.date,amount:event.savingAmount??event.amount,source:savingSourceForEvent(event),note:event.note,fromAccountId:event.fromAccountId,toAccountId:event.toAccountId,origin:'event' as const}));
  return [...legacy,...events].sort((a,b)=>b.date.localeCompare(a.date)||b.id.localeCompare(a.id));
}

export function savingsBreakdown(data:FinanceData,month:string,asOf?:string){
  const rows=savingsHistory(data,month).filter(row=>!asOf||month!==asOf.slice(0,7)||row.date<=asOf);
  const bySource:Record<SavingSource,number>={pay_and_save:0,manual_transfer:0,cash_offset:0};
  for(const row of rows)bySource[row.source]+=row.amount;
  return {rows,bySource,total:Object.values(bySource).reduce((sum,value)=>sum+value,0)};
}

export function operationalMonthlyFlow(data:FinanceData,month:string,asOf?:string){
  return monthlyFlow(data,month,asOf);
}
