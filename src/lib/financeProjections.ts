import type { FinanceData, ReviewSuggestion, SplitPart } from '../types.js';
import { allAccounts, effectiveLegacySemantics, effectiveLegacyTransactions, flowImpactEvent, flowImpactLegacy, monthRange } from './domain.js';
import { cleanNote } from './format.js';
import { centsToMoney, isPositiveCentExactMoneyValue, moneyToCents } from './money.js';
import { categoryKey, categoryTree } from './categories.js';

// Route-level read projections. Keep these out of the eager ledger/migration
// module so auth/bootstrap does not ship reporting or review-only code.
interface ExpenseAllocation {
  sourceId:string;
  partId?:string;
  partLabel?:string;
  date:string;
  note:string;
  counterpartyId?:string;
  category: string;
  subcategory?: string;
  cents: number;
}
export function expenseAllocations(data: FinanceData, month: string, asOf?: string): ExpenseAllocation[] {
  const range=monthRange(month);
  const end=asOf&&month===asOf.slice(0,7)?asOf:range.end;
  const includes=(date:string)=>date>=range.start&&date<=end;
  const rows:ExpenseAllocation[]=[];
  // Resolve only durable, unambiguous aliases. Keep a moved child's
  // historical parent; changing a taxonomy must not rewrite actual postings.
  const identities=Object.values(data.state.settings.categoryIdentities??{}).filter(record=>record.kind==='expense');
  // Unicode normalization is identical for repeated labels within this call.
  // Never retain it across calls or use it as the display-label cache key.
  const normalizedLabels=new Map<string,string>();
  const normalizedLabel=(label:string)=>{
    const cached=normalizedLabels.get(label);
    if(cached!==undefined)return cached;
    const key=categoryKey(label);
    normalizedLabels.set(label,key);
    return key;
  };
  const matches=(record:typeof identities[number],key:string)=>[record.label,...record.aliases].some(value=>normalizedLabel(value)===key);
  // Only reuse exact trimmed label pairs within this invocation. Unknown or
  // ambiguous labels must retain their original spelling; a later projection
  // must see the latest identity records even if the data object is reused.
  const resolved=new Map<string,Map<string|undefined,{category:string;subcategory:string|undefined}>>();
  const resolve=(rawCategory:string,rawSubcategory:string|undefined)=>{
    let labels=resolved.get(rawCategory);
    if(!labels){labels=new Map();resolved.set(rawCategory,labels);}
    const cached=labels.get(rawSubcategory);
    if(cached)return cached;
    let cat=rawCategory,sub=rawSubcategory;
    const categoryLookup=normalizedLabel(cat);
    const parents=identities.filter(record=>!record.parentId&&matches(record,categoryLookup));
    if(parents.length===1){
      cat=parents[0].label;
      if(sub){
        const childLookup=normalizedLabel(sub);
        const children=identities.filter(record=>(record.parentId===parents[0].id||(record.parentAliases??[]).includes(parents[0].id))&&matches(record,childLookup));
        if(children.length===1)sub=children[0].label;
      }
    }
    const result={category:cat,subcategory:sub};
    labels.set(rawSubcategory,result);
    return result;
  };
  const add=(source:{id:string;date:string;note:string;counterpartyId?:string},origin:'legacy'|'event',category:string|undefined,subcategory:string|undefined,amount:number,part?:SplitPart)=>{
    const cents=moneyToCents(amount);
    if(!Number.isSafeInteger(cents)||cents===0)return;
    const {category:cat,subcategory:sub}=resolve(category?.trim()||'Άλλο',subcategory?.trim()||undefined);
    rows.push({sourceId:origin+':'+source.id,...(part?{partId:part.id,partLabel:part.label}:{}),date:source.date,note:source.note,counterpartyId:source.counterpartyId,category:cat,subcategory:sub,cents});
  };
  for(const tx of effectiveLegacyTransactions(data)){
    if(!includes(tx.date))continue;
    const semantic=effectiveLegacySemantics(data,tx);
    if(semantic.kind==='split'){
      for(const part of semantic.parts){
        const kind=part.kind??'expense';
        if(kind==='expense')add(tx,'legacy',part.category,part.subcategory,part.amount,part);
        else if(kind==='refund')add(tx,'legacy',part.category,part.subcategory,-part.amount,part);
      }
      continue;
    }
    add(tx,'legacy',semantic.category,semantic.subcategory,flowImpactLegacy(data,tx).expense);
  }
  for(const event of data.state.events??[]){
    if(!includes(event.date))continue;
    if(event.kind==='split'){
      // Modern split events are expense-only by the existing ledger contract.
      for(const part of event.parts??[])add(event,'event',part.category,part.subcategory,part.amount,part);
      continue;
    }
    add(event,'event',event.category,event.subcategory,flowImpactEvent(event).expense);
  }
  return rows;
}

export function categoryTotals(data: FinanceData, month: string, asOf?: string) {
  const totals=new Map<string,{name:string;cents:number}>();
  for(const row of expenseAllocations(data,month,asOf)){
    const key=categoryKey(row.category),prior=totals.get(key);
    totals.set(key,{name:row.category,cents:(prior?.cents??0)+row.cents});
  }
  return [...totals.values()].map(({name,cents})=>({name,value:Math.max(0,centsToMoney(cents))})).filter(x=>x.value>.005).sort((a,b)=>b.value-a.value);
}

const amountRegex = /(?:^|[^\d])(\d{1,4}(?:[.,]\d{1,2})?)\s*€/g;
function moneyMentions(note: string) {
  return [...note.matchAll(amountRegex)].map((m) => Number(m[1].replace(',', '.'))).filter(Number.isFinite);
}

export function suggestSplitParts(noteInput: string, fallbackCategory = 'Άλλο'): SplitPart[] {
  const note = cleanNote(noteInput);
  const parts: SplitPart[] = [];
  for (const rawLine of note.split(/\n+/)) {
    const line = rawLine.trim(); if (!line) continue;
    const values = [...line.matchAll(/(\d{1,5}(?:[.,]\d{1,2})?)\s*€/g)].map(m=>Number(m[1].replace(',','.'))).filter(v=>v>0);
    if (!values.length) continue;
    const amount = values.reduce((s,v)=>s+v,0);
    const upper=line.toLocaleUpperCase('el-GR');
    const kind: SplitPart['kind'] = /ΕΠΙΣΤΡΟΦ/.test(upper)?'refund':/(ΜΙΣΘ|ΕΠΙΔΟΜ|ΔΩΡΟ)/.test(upper)?'income':/ΑΠΟΤΑΜΙΕΥΣ|PAY&SAVE/.test(upper)?'saving':/ΔΙ[ΟΌ]ΡΘΩΣ/.test(upper)?'reconciliation':/ΜΕΤΑΦΟΡ|ΑΝΑΛΗΨ/.test(upper)?'transfer':'expense';
    const label=line.replace(/\s*[:=]?\s*\d[\d.,]*(?:\s*€)?[\s\S]*$/,'').trim()||line.slice(0,40);
    parts.push({id:`sp-${parts.length}-${Math.random().toString(36).slice(2,6)}`,label,category:fallbackCategory,amount:Number(amount.toFixed(2)),kind});
  }
  return parts;
}

export function reviewSuggestions(data: FinanceData): ReviewSuggestion[] {
  const decisions = data.state.reviewDecisions ?? {};
  const suggestions: ReviewSuggestion[] = [];
  for (const tx of effectiveLegacyTransactions(data)) {
    const existingDecision=decisions[tx.id];
    if(existingDecision?.status==='confirmed'||existingDecision?.status==='kept') continue;
    if(existingDecision?.status==='snoozed'&&existingDecision.snoozedUntil&&existingDecision.snoozedUntil>new Date().toISOString()) continue;
    const note = cleanNote(tx.note);
    const upper = note.toLocaleUpperCase('el-GR');
    const mentions = moneyMentions(note);
    const mixed = mentions.length >= 2 || /\n\s*\+|\n.+:/m.test(note);
    if (/PAY&SAVE/.test(upper)) suggestions.push({ transaction: tx, semanticKind: 'saving_cash_offset', confidence: 'high', reason: 'Το Pay&Save είναι αποταμίευση/εσωτερική κίνηση, όχι νέο εισόδημα ή έξοδο.' });
    else if (/ΑΠΟΤΑΜΙΕΥΣ/.test(upper)) suggestions.push({ transaction: tx, semanticKind: mixed ? 'split_required' : 'saving_cash_offset', confidence: mixed ? 'medium' : 'high', reason: mixed ? 'Το σχόλιο περιέχει αποταμίευση μαζί με άλλο οικονομικό γεγονός και χρειάζεται split.' : 'Η κίνηση περιγράφεται ρητά ως αποταμίευση.' });
    else if (/ΑΝΑΛΗΨΗ ΑΠΟ/.test(upper)) suggestions.push({ transaction: tx, semanticKind: mixed ? 'split_required' : 'withdrawal', confidence: mixed ? 'medium' : 'high', reason: mixed ? 'Ανάληψη και πραγματικά έξοδα εμφανίζονται στην ίδια εγγραφή.' : 'Η ανάληψη είναι μεταφορά τραπεζικού υπολοίπου σε μετρητά, όχι expense.' });
    else if (/ΠΛΗΡΩΜΗ ΠΙΣΤΩΤΙΚΗΣ/.test(upper)) suggestions.push({ transaction: tx, semanticKind: 'card_payment', confidence: 'medium', reason: 'Η εξόφληση πιστωτικής συνήθως είναι liability transfer. Απαιτεί έλεγχο επειδή το legacy ιστορικό ίσως περιέχει τις αγορές μέσα στο ίδιο σχόλιο.' });
    else if (/ΔΙ[ΟΌ]ΡΘΩΣ/.test(upper)) suggestions.push({ transaction: tx, semanticKind: mixed ? 'split_required' : 'reconciliation', confidence: mixed ? 'medium' : 'high', reason: mixed ? 'Η διόρθωση είναι αναμεμειγμένη με πραγματική αγορά.' : 'Η καθαρή διόρθωση υπολοίπου πρέπει να εξαιρεθεί από spending.' });
    else if (/ΕΠΙΣΤΡΟΦ/.test(upper)) suggestions.push({ transaction: tx, semanticKind: mixed ? 'split_required' : 'refund', confidence: mixed ? 'medium' : 'medium', reason: mixed ? 'Η επιστροφή είναι μαζί με άλλο έσοδο/έξοδο.' : 'Η επιστροφή αγοράς πρέπει να μειώνει spending αντί να εμφανίζεται ως κανονικό income.' });
    else if (/IRIS/.test(upper)) suggestions.push({ transaction: tx, semanticKind: 'iris_context', confidence: 'low', reason: 'Το IRIS μπορεί να είναι πληρωμή, επιστροφή, δανεικό ή ανταλλαγή μετρητών και χρειάζεται ανθρώπινη επιβεβαίωση.' });
  }
  return suggestions.sort((a, b) => ({ high: 0, medium: 1, low: 2 }[a.confidence] - { high: 0, medium: 1, low: 2 }[b.confidence]));
}

export function frequentDescriptions(data: FinanceData, type: 'expense' | 'income' = 'expense', limit = 12, asOf?: string) {
  const tree=categoryTree(data.state.settings,type);
  const eligible=new Set(allAccounts(data).filter(account=>account.kind!=='credit'&&account.showInQuickChoices!==false).map(account=>account.id));
  const scheduledIds=new Set((data.state.scheduled??[]).map(row=>row.completedEventId).filter(Boolean));
  const map = new Map<string, { label: string; count: number; category: string; subcategory?: string; accountId?: string; lastAmount: number; lastDate: string }>();
  const latest=new Map<string,string>();
  const record = (note: string, amount: number, date: string, order:string, category?: string, accountId?: string, subcategory?:string) => {
    if((asOf&&date>asOf)||!isPositiveCentExactMoneyValue(amount)||!accountId||!eligible.has(accountId))return;
    const active=tree.find(c=>categoryKey(c.name)===categoryKey(category??''));
    if(!active)return;
    const child=subcategory?active.subcategories.find(s=>categoryKey(s)===categoryKey(subcategory)):undefined;
    if(subcategory&&!child)return;
    const label = cleanNote(note).split('\n')[0].replace(/:\s*[-+]?\d.*$/, '').trim().slice(0, 42);
    if (!label || label.length < 2) return;
    const prev = map.get(label) ?? { label, count: 0, category: active.name, subcategory:child, accountId, lastAmount: amount, lastDate: date };
    prev.count += 1;
    const key=date+'|'+order;
    if (!latest.has(label)||key>latest.get(label)!) { prev.lastDate = date; prev.lastAmount = amount; prev.category = active.name; prev.subcategory=child; prev.accountId = accountId; latest.set(label,key); }
    map.set(label, prev);
  };
  for (const tx of effectiveLegacyTransactions(data)) {
    const semantic=effectiveLegacySemantics(data,tx);
    if (semantic.kind!==type||tx.recurringId||semantic.parts.length) continue;
    record(tx.note, tx.amount, tx.date, '0|'+tx.id, semantic.category, tx.accountId,semantic.subcategory);
  }
  for (const event of data.state.events ?? []) {
    if (event.kind !== type || event.feeForEventId || event.recurringId || event.loanId || event.sharedPurchaseGroupId || event.funding?.length || event.cardId || event.statementId || event.parts?.length || scheduledIds.has(event.id)) continue;
    const leg=event.legs[0];
    if(event.legs.length!==1||!leg||leg.accountId!==event.accountId||moneyToCents(leg.amount)!==(type==='expense'?-1:1)*moneyToCents(event.amount))continue;
    record(event.note, event.amount, event.date, '1|'+event.createdAt+'|'+event.id, event.category, event.accountId,event.subcategory);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.lastDate.localeCompare(a.lastDate) || a.label.localeCompare(b.label,'el') || a.label.localeCompare(b.label)).slice(0, limit);
}

export function dailyExpenseSeries(data: FinanceData, month: string) {
  const { start, end } = monthRange(month);
  const map = new Map<string, number>();
  for (const tx of effectiveLegacyTransactions(data)) {
    if (tx.date < start || tx.date > end) continue;
    const f = flowImpactLegacy(data, tx); map.set(tx.date, (map.get(tx.date) ?? 0) + f.expense);
  }
  for (const event of data.state.events ?? []) {
    if (event.date < start || event.date > end) continue;
    const f = flowImpactEvent(event); map.set(event.date, (map.get(event.date) ?? 0) + f.expense);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date: date.slice(-2), value: Math.max(0, value) }));
}