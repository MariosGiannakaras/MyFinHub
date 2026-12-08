import type { EventKind } from '../types.js';

export type EntryIntent='expense'|'income'|'transfer'|'withdrawal'|'saving'|'refund'|'reconciliation'|'split';

type EntryIntentDefinition={
  intent:EntryIntent;
  kind:Extract<EventKind,'expense'|'income'|'transfer'|'withdrawal'|'saving_cash_offset'|'refund'|'reconciliation'|'split'>;
  label:string;
  description:string;
};

export const ENTRY_INTENTS:readonly EntryIntentDefinition[]=[
  {intent:'expense',kind:'expense',label:'Έξοδο',description:'Πλήρωσα για κάτι'},
  {intent:'income',kind:'income',label:'Έσοδο',description:'Μπήκαν χρήματα'},
  {intent:'transfer',kind:'transfer',label:'Μεταφορά',description:'Μεταξύ λογαριασμών'},
  {intent:'withdrawal',kind:'withdrawal',label:'Ανάληψη',description:'Μετέφερα χρήματα σε μετρητά'},
  {intent:'saving',kind:'saving_cash_offset',label:'Αποταμίευση',description:'Μετέφερα χρήματα στην άκρη'},
  {intent:'refund',kind:'refund',label:'Επιστροφή',description:'Μου επέστρεψαν χρήματα από αγορά'},
  {intent:'reconciliation',kind:'reconciliation',label:'Διόρθωση',description:'Διόρθωσα πραγματικό υπόλοιπο'},
  {intent:'split',kind:'split',label:'Σύνθετη αγορά',description:'Μία πληρωμή, πολλές κατηγορίες'},
] as const;

/** Explicit shortcuts are draft navigation, never new posting kinds or OCR classification. */
type EntryShortcut={
  id:string;kind:EventKind;label:string;effect:string;
  cashDirection?:'bank-to-cash'|'cash-to-bank';
  lendingAction?:'lend'|'repay';
};
export const ENTRY_SHORTCUTS:readonly EntryShortcut[]=[
  {id:'bank-to-cash',kind:'transfer',label:'Έστειλα από τράπεζα, πήρα μετρητά',effect:'Μεταφορά από τραπεζικό λογαριασμό σε μετρητά. Δεν είναι έσοδο, έξοδο ή δανεικά.',cashDirection:'bank-to-cash'},
  {id:'cash-to-bank',kind:'transfer',label:'Έδωσα μετρητά, πήρα στην τράπεζα',effect:'Μεταφορά από μετρητά σε τραπεζικό λογαριασμό. Δεν είναι έσοδο, έξοδο ή δανεικά.',cashDirection:'cash-to-bank'},
  {id:'lend',kind:'lending',label:'Δάνεισα χρήματα σε άλλον',effect:'Δημιουργείται απαίτηση, όχι προσωπικό έξοδο.',lendingAction:'lend'},
  {id:'repay',kind:'repayment',label:'Μου επέστρεψαν δανεικά',effect:'Μειώνεται η απαίτηση, δεν δημιουργείται έσοδο.',lendingAction:'repay'},
  {id:'store-refund',kind:'refund',label:'Επιστροφή χρημάτων από αγορά',effect:'Μειώνεται η πραγματική δαπάνη της επιλεγμένης κατηγορίας.'},
  {id:'gift-given',kind:'expense',label:'Έδωσα χρηματικό δώρο',effect:'Προσωπική δαπάνη, χωρίς απαίτηση επιστροφής.'},
  {id:'gift-received',kind:'income',label:'Έλαβα χρηματικό δώρο',effect:'Έσοδο μόνο αν δεν υπάρχει υποχρέωση επιστροφής.'},
];

const BY_INTENT=new Map(ENTRY_INTENTS.map(item=>[item.intent,item]));

export function entryKindForIntent(intent:EntryIntent){return BY_INTENT.get(intent)!.kind}
export function entryIntentForKind(kind:EventKind):EntryIntent|null{return ENTRY_INTENTS.find(item=>item.kind===kind)?.intent??null}

type FrequentEntrySuggestion={
  lastAmount:number;
  category?:string;
  subcategory?:string;
  accountId?:string;
};

type StructuredEntryPreset={
  amount:number;
  category?:string;
  subcategory?:string;
  accountId?:string;
};

/**
 * Frequent-entry suggestions accelerate structured fields only. Their display
 * label describes why the suggestion exists; it is not the user's comment.
 */
export function structuredPresetFromFrequent(suggestion:FrequentEntrySuggestion):StructuredEntryPreset{
  return {
    amount:Number.isFinite(Number(suggestion.lastAmount))?Number(suggestion.lastAmount):0,
    category:suggestion.category||undefined,
    subcategory:suggestion.subcategory||undefined,
    accountId:suggestion.accountId||undefined,
  };
}
