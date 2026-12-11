import type {CounterpartyRecord,FinanceData,FinanceEvent} from '../types.js';

export function counterpartyNameKey(value:string){
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
    .toLocaleLowerCase('el-GR').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
export function counterpartyKindForEvent(kind:FinanceEvent['kind']):CounterpartyRecord['kind']|null{
  if(['expense','card_purchase','split','refund'].includes(kind))return 'merchant';
  if(['income','lending','repayment','lending_writeoff'].includes(kind))return 'beneficiary';
  return null;
}
/** A suggestion is not a selection. Never infer an ID from OCR or historic notes. */
export function findCounterpartySuggestion(data:FinanceData,label:string,kind:CounterpartyRecord['kind']){
  const key=counterpartyNameKey(label);
  if(key.length<2)return null;
  const matches=(data.state.counterparties??[]).filter(row=>row.kind===kind&&
    [row.displayName,...(row.aliases??[])].some(item=>counterpartyNameKey(item)===key));
  return matches.length===1?matches[0]:null;
}
function sameCounterpartySnapshot(a:CounterpartyRecord,b:CounterpartyRecord){
  return a.id===b.id&&a.kind===b.kind&&a.createdAt===b.createdAt&&a.updatedAt===b.updatedAt&&a.displayName===b.displayName&&JSON.stringify(a.aliases??[])===JSON.stringify(b.aliases??[]);
}

/** Pure revisioned state updater: IDs and historical finance descriptions are immutable. */
export function withCounterparty(data:FinanceData,requested:CounterpartyRecord,expected?:CounterpartyRecord|null):FinanceData{
  const original=data.state.counterparties??[];
  if(original.length>=2000&&!original.some(row=>row.id===requested.id))throw new Error('Ξεπεράστηκε το όριο αντισυμβαλλομένων.');
  if(!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/.test(requested.id))throw new Error('Μη έγκυρη ταυτότητα αντισυμβαλλομένου.');
  const name=requested.displayName.trim();
  if(name.length<2||name.length>120)throw new Error('Το όνομα πρέπει να έχει 2 έως 120 χαρακτήρες.');
  const aliases=[...new Set((requested.aliases??[]).map(s=>s.trim()).filter(Boolean))];
  if(aliases.length>16||aliases.some(s=>s.length>120))throw new Error('Μη έγκυρα ψευδώνυμα.');
  const requestedKeys=new Set([name,...aliases].map(counterpartyNameKey));
  if(requestedKeys.size!==aliases.length+1||[...requestedKeys].some(key=>key.length<2))
    throw new Error('Οι εναλλακτικές ονομασίες πρέπει να είναι μοναδικές και κατανοητές.');
  if(original.some(row=>row.id!==requested.id&&row.kind===requested.kind&&
    [row.displayName,...(row.aliases??[])].some(value=>requestedKeys.has(counterpartyNameKey(value)))))
    throw new Error('Υπάρχει ήδη ταυτότητα με αυτή την ονομασία ή ψευδώνυμο.');
  const old=original.find(row=>row.id===requested.id);
  if(expected===null?Boolean(old):expected!==undefined&&(!old||!sameCounterpartySnapshot(old,expected)))throw new Error('Η ταυτότητα έχει αλλάξει. Ανανέωσε τα στοιχεία.');
  if(old&&(old.kind!==requested.kind||old.createdAt!==requested.createdAt)){
    throw new Error('Η ταυτότητα και ο αρχικός τύπος δεν τροποποιούνται.');
  }
  const value:CounterpartyRecord={...requested,displayName:name,aliases,createdAt:old?.createdAt??requested.createdAt};
  const list=old?original.map(row=>row.id===requested.id?value:row):[...original,value];
  return {...data,state:{...data.state,counterparties:list}};
}
/** Links a posted finance event to an existing owner-chosen immutable ID. */
export function withEventCounterparty(data:FinanceData,eventId:string,counterpartyId:string|undefined,now:string):FinanceData{
  const events=data.state.events??[];
  const old=events.find(event=>event.id===eventId);
  if(!old)throw new Error('Η κίνηση δεν υπάρχει πλέον.');
  const expected=counterpartyKindForEvent(old.kind);
  if(!expected)throw new Error('Αυτός ο τύπος κίνησης δεν υποστηρίζει αντισυμβαλλόμενο.');
  if(counterpartyId){
    const entry=(data.state.counterparties??[]).find(row=>row.id===counterpartyId);
    if(!entry||entry.kind!==expected)throw new Error('Η επιλεγμένη ταυτότητα δεν είναι διαθέσιμη.');
  }
  return {...data,state:{...data.state,events:events.map(event=>event.id===eventId?
    {...event,counterpartyId,updatedAt:now}:event)}};
}

export function counterpartyUsageCount(data:FinanceData,counterpartyId:string){
  return (data.state.events??[]).filter(event=>event.counterpartyId===counterpartyId).length;
}

export function withoutUnusedCounterparty(data:FinanceData,counterpartyId:string,expected?:CounterpartyRecord):FinanceData{
  const records=data.state.counterparties??[];
  const original=records.find(row=>row.id===counterpartyId);
  if(!original||(expected&&!sameCounterpartySnapshot(original,expected)))throw new Error('Η ταυτότητα δεν βρέθηκε ή έχει αλλάξει.');
  if(counterpartyUsageCount(data,counterpartyId)>0){
    throw new Error('Η ταυτότητα χρησιμοποιείται σε καταγεγραμμένες συναλλαγές. Χρησιμοποίησε «Συγχώνευση» για να τη μεταφέρεις.');
  }
  return {...data,state:{...data.state,counterparties:records.filter(row=>row.id!==counterpartyId)}};
}

export function mergeCounterparties(data:FinanceData,sourceId:string,targetId:string,now=new Date().toISOString(),expected?:{source:CounterpartyRecord;target:CounterpartyRecord}):FinanceData{
  if(sourceId===targetId)throw new Error('Επίλεξε διαφορετική ταυτότητα προορισμού.');
  const records=data.state.counterparties??[];
  const source=records.find(row=>row.id===sourceId);
  const target=records.find(row=>row.id===targetId);
  if(!source||!target)throw new Error('Μία από τις επιλεγμένες ταυτότητες δεν βρέθηκε.');
  if(expected&&(!sameCounterpartySnapshot(source,expected.source)||!sameCounterpartySnapshot(target,expected.target)))throw new Error('Οι ταυτότητες έχουν αλλάξει. Επιβεβαίωσε ξανά τη συγχώνευση.');
  if(source.kind!==target.kind)throw new Error('Η συγχώνευση επιτρέπεται μόνο μεταξύ ταυτοτήτων του ίδιου τύπου.');
  const targetKeys=new Set([target.displayName,...(target.aliases??[])].map(counterpartyNameKey));
  const mergedAliases=[...(target.aliases??[])];
  for(const candidate of [source.displayName,...(source.aliases??[])]){
    const clean=candidate.trim();
    const key=counterpartyNameKey(clean);
    if(!clean||key.length<2)throw new Error('Η αρχική ταυτότητα έχει μη έγκυρη εναλλακτική ονομασία. Δεν έγινε καμία αλλαγή.');
    if(targetKeys.has(key))continue;
    if(mergedAliases.length>=16)throw new Error('Η συγχώνευση υπερβαίνει το όριο των 16 εναλλακτικών ονομασιών. Δεν έγινε καμία αλλαγή.');
    targetKeys.add(key);
    mergedAliases.push(clean);
  }
  const updatedTarget:CounterpartyRecord={...target,aliases:mergedAliases,updatedAt:now};
  const remaining={...data,state:{...data.state,counterparties:records.filter(row=>row.id!==sourceId)}};
  const merged=withCounterparty(remaining,updatedTarget);
  const nextEvents=(data.state.events??[]).map(event=>event.counterpartyId===sourceId?{...event,counterpartyId:targetId,updatedAt:now}:event);
  return {...merged,state:{...merged.state,events:nextEvents}};
}
