import { useState } from 'react';
import { useDurableConfirmation } from '../hooks/useDurableConfirmation';
import { parseMoneyInputAmount } from '../lib/moneyInput';
import { Copy, Gauge, Pencil, Plus, Trash2, X } from 'lucide-react';
import { AppSelectInput } from './AppSelectInput';
import { AppTextInput } from './AppTextInput';
import { Button } from './Button';
import { CategorySelectInput } from './CategorySelectInput';
import { ConfirmDialog } from './ConfirmDialog';
import { FormError } from './FormError';
import { IconButton } from './IconButton';
import { MoneyInput } from './MoneyInput';
import { activeBudgetPath, budgetProgress, budgetStableId, copyableBudgetDefinitions, matchingBudget, normalizeBudget, withBudgetDefinition, withoutBudgetDefinition } from '../lib/budgets';
import { categoryPath, categoryTree } from '../lib/categories';
import { money } from '../lib/format';
import { availableReportingMonth } from '../lib/reportingPeriod';
import { userErrorMessage } from '../lib/userMessage';
import type { FinanceData, MonthlyBudget } from '../types';

// Only Reports budgets; transaction automation CRUD is owned by Settings Rules.
const now=()=>new Date().toISOString();
export function BudgetRuleSettings({data,asOf,privacyVisible=true,budgetMonth,budgetRows,onUpsertBudget,onDeleteBudget,onCopyPreviousBudgets}:{
  data:FinanceData;asOf:string;privacyVisible?:boolean;budgetMonth?:string;
  budgetRows?:ReturnType<typeof budgetProgress>;
  onUpsertBudget:(budget:MonthlyBudget,expected:MonthlyBudget|null)=>Promise<void>;onDeleteBudget:(expected:MonthlyBudget)=>Promise<void>;onCopyPreviousBudgets?:(fromMonth:string,toMonth:string)=>Promise<void>;
}){
  const privacyMoney=(amount:number)=>privacyVisible?money.format(amount):'•••••• €';
  const expenseTree=categoryTree(data.state.settings,'expense');
  const expenseFallback=expenseTree[0]?.name||data.state.settings.expenseCategories[0]||'Άλλο';
  const [internalMonth,setInternalMonth]=useState(asOf.slice(0,7));
  const month=budgetMonth??internalMonth;
  const [budgetScope,setBudgetScope]=useState<MonthlyBudget['scope']>('category');
  const [budgetCategory,setBudgetCategory]=useState(expenseFallback);
  const [budgetSubcategory,setBudgetSubcategory]=useState('');
  const [budgetCarryover,setBudgetCarryover]=useState(false);
  const [editingBudget,setEditingBudget]=useState<MonthlyBudget|null>(null);
  const editingBudgetId=editingBudget?.id??null;
  const [budgetAmount,setBudgetAmount]=useState('');
  const [budgetAlert,setBudgetAlert]=useState('80');
  const [budgetError,setBudgetError]=useState('');
  const mutation=useDurableConfirmation();
  const {busy,unverified}=mutation;
  const blocked=busy||unverified;
  const [budgetListLimit,setBudgetListLimit]=useState(24);
  const [confirmDelete,setConfirmDelete]=useState<MonthlyBudget|null>(null);
  const [budgetStatus,setBudgetStatus]=useState('');
  // The Reports overview owns this canonical snapshot. Reuse it across this
  // editor's busy/error renders; preserve standalone behavior when not supplied.
  const budgets=budgetRows??budgetProgress(data,month,asOf);
  const visibleBudgets=budgets.slice(0,budgetListLimit);
  const previousMonth=availableReportingMonth(month,-1);
  const copyablePreviousBudgets=previousMonth?copyableBudgetDefinitions(data,previousMonth,month):[];
  const editBudget=(id:string)=>{
    const current=(data.state.budgets??[]).find(item=>item.id===id);
    if(!current||blocked)return;
    setEditingBudget(current);
    setInternalMonth(current.month);
    setBudgetScope(current.scope);
    setBudgetCategory(current.category??expenseFallback);
    setBudgetSubcategory(current.subcategory??'');
    setBudgetAmount(current.amount.toFixed(2).replace('.',','));
    setBudgetAlert(String(Number(((current.alertThreshold??.8)*100).toFixed(2))));
    setBudgetCarryover(current.carryover===true);
    setBudgetError('');setBudgetStatus('');mutation.resetError();
  };
  const cancelEdit=()=>{setEditingBudget(null);setBudgetAmount('');setBudgetError('');mutation.resetError()};
  const copyPreviousMonth=async()=>{
    if(blocked||!previousMonth||!copyablePreviousBudgets.length||!onCopyPreviousBudgets)return;
    setBudgetError('');setBudgetStatus('');
    if(await mutation.run(()=>onCopyPreviousBudgets(previousMonth,month),'Δεν ήταν δυνατή η αντιγραφή από τον προηγούμενο μήνα.')){
      setBudgetStatus('Τα διαθέσιμα όρια του προηγούμενου μήνα αντιγράφηκαν. Τα υπάρχοντα όρια διατηρήθηκαν.');
    }
  };
  const saveBudget=async()=>{
    if(blocked)return;
    mutation.resetError();setBudgetError('');setBudgetStatus('');
    try{
      const amount=parseMoneyInputAmount(budgetAmount);
      const alert=parseMoneyInputAmount(budgetAlert);
      if(amount===null||amount<=0||alert===null)throw new Error('Έλεγξε το ποσό και το ποσοστό προειδοποίησης.');
      if(editingBudget&&editingBudget.month!==month)throw new Error('Ο επιλεγμένος μήνας άλλαξε. Ακύρωσε και άνοιξε ξανά την επεξεργασία.');
      const category=budgetScope==='overall'?undefined:budgetCategory;
      const subcategory=budgetScope==='subcategory'?budgetSubcategory:undefined;
      const unchanged=editingBudget&&editingBudget.scope===budgetScope&&editingBudget.category===category&&editingBudget.subcategory===subcategory;
      const path=unchanged?{category,subcategory,categoryIdentityId:editingBudget.categoryIdentityId,subcategoryIdentityId:editingBudget.subcategoryIdentityId}
        :activeBudgetPath(data,{scope:budgetScope,category,subcategory});
      if(!path)throw new Error('Διάλεξε ενεργή κατηγορία ή υποκατηγορία.');
      const id=budgetStableId(month,budgetScope,path.category,path.subcategory,path.categoryIdentityId,path.subcategoryIdentityId);
      const timestamp=now();
      const draft=normalizeBudget({id,month,scope:budgetScope,...path,carryover:budgetCarryover,amount,alertThreshold:alert/100,createdAt:timestamp,updatedAt:timestamp});
      const matches=(data.state.budgets??[]).filter(item=>item.month===month&&matchingBudget(data,item,draft));
      if(!editingBudget&&matches.length>1)throw new Error('Υπάρχουν πολλαπλά όρια για αυτή την κατηγορία. Επεξεργάσου το συγκεκριμένο όριο.');
      const expected=editingBudget??matches[0]??null;
      const next=normalizeBudget({...draft,id:expected&&matchingBudget(data,expected,draft)?expected.id:id,createdAt:expected?.createdAt??timestamp});
      withBudgetDefinition(data,next,expected);
      if(await mutation.run(()=>onUpsertBudget(next,expected),'Δεν μπορέσαμε να αποθηκεύσουμε τον προϋπολογισμό.')){
        setBudgetAmount('');
        setEditingBudget(null);
      }
    }catch(error){setBudgetError(userErrorMessage(error,'Δεν μπορέσαμε να αποθηκεύσουμε τον προϋπολογισμό. Έλεγξε τα στοιχεία και δοκίμασε ξανά.'))}
  };
  const deleteBudget=async(expected:MonthlyBudget)=>{
    if(blocked)return;
    setBudgetError('');setBudgetStatus('');mutation.resetError();
    try{withoutBudgetDefinition(data,expected)}catch(error){setBudgetError(userErrorMessage(error,'Ο προϋπολογισμός έχει αλλάξει.'));return}
    if(await mutation.run(()=>onDeleteBudget(expected),'Δεν μπορέσαμε να διαγράψουμε τον προϋπολογισμό.')){
      if(editingBudgetId===expected.id)cancelEdit();setConfirmDelete(null);
    }
  };
  return <div className="budget-rule-settings">
    <section className="panel surface-raised budget-settings-panel" data-budget-management><div className="panel-head"><div><span>Προϋπολογισμοί περιόδου</span><small>Όρισε συνολικό όριο, ανά κατηγορία ή υποκατηγορία. Η μεταφορά ορίου και οι γνωστές εκκρεμείς υποχρεώσεις εμφανίζονται χωριστά από τις πραγματικές δαπάνες.</small></div><Gauge/></div>
      <div className="settings-form budget-editor-grid">
        {budgetMonth?null:<label><span>Μήνας</span><AppTextInput disabled={blocked} type="month" value={month} onChange={event=>setInternalMonth(event.target.value)}/></label>}
        <label><span>Τύπος ορίου</span><AppSelectInput disabled={blocked} value={budgetScope} onChange={event=>setBudgetScope(event.target.value as MonthlyBudget['scope'])}>
          <option value="category">Κατηγορία</option><option value="subcategory">Υποκατηγορία</option><option value="overall">Συνολικό όριο</option>
        </AppSelectInput></label>
        {budgetScope!=='overall'?<label><span>{budgetScope==='subcategory'?'Κατηγορία / υποκατηγορία':'Κατηγορία'}</span>
          <CategorySelectInput disabled={blocked} settings={data.state.settings} kind="expense"
            category={budgetCategory} subcategory={budgetScope==='subcategory'?budgetSubcategory:''}
            includeSubcategories={budgetScope==='subcategory'}
            onChange={selection=>{setBudgetCategory(selection.category);setBudgetSubcategory(selection.subcategory)}}/>
        </label>:null}
        <label><span>Όριο €</span><MoneyInput disabled={blocked} value={budgetAmount} onValueChange={setBudgetAmount} placeholder="0,00" invalid={Boolean(budgetError)}/></label>
        <label><span>Προειδοποίηση %</span><AppTextInput disabled={blocked} inputMode="decimal" value={budgetAlert} onChange={event=>setBudgetAlert(event.target.value.replace(',','.'))}/></label>
        <label className="app-checkbox-choice budget-carryover-toggle"><input type="checkbox" disabled={blocked} checked={budgetCarryover} onChange={event=>setBudgetCarryover(event.target.checked)}/>
          <span>Προαιρετική μεταφορά αχρησιμοποίητου ορίου από τον προηγούμενο μήνα</span>
        </label>
      </div>
      {editingBudgetId?<p className="logic-note compact" role="status">Επεξεργασία υπάρχοντος προϋπολογισμού · οι αλλαγές αποθηκεύονται μία φορά με δυνατότητα αναίρεσης.</p>:null}
      {budgetStatus?<div className="action-status" role="status" aria-live="polite">{budgetStatus}</div>:null}
      {budgetError||mutation.error?<FormError id="budget-editor-error">{mutation.error||budgetError}</FormError>:null}<div className="editor-actions" style={{justifyContent:'flex-start'}}><Button type="button" variant="primary" disabled={blocked} onClick={()=>void saveBudget()}><Plus size={16}/> {editingBudgetId?'Αποθήκευση αλλαγών':'Αποθήκευση προϋπολογισμού'}</Button>{editingBudgetId?<Button type="button" variant="secondary" disabled={busy} onClick={cancelEdit}><X size={15}/> Ακύρωση</Button>:onCopyPreviousBudgets&&copyablePreviousBudgets.length?<Button type="button" variant="secondary" disabled={blocked} onClick={()=>void copyPreviousMonth()}><Copy size={15}/> Αντιγραφή από προηγούμενο μήνα</Button>:null}</div>
      {budgets.length?<><div className="budget-settings-list">{visibleBudgets.map(row=><article key={row.id} className={`budget-setting-row ${row.status}`}><div><b>{row.scope==='overall'?'Συνολικό όριο':row.scope==='subcategory'?categoryPath(row.category,row.subcategory):row.category}</b>
        <small>Πραγματική χρήση: {privacyMoney(row.used)} από {privacyMoney(row.limit)} · {Math.round(row.ratio*100)}%</small>
        {row.carryover?<small>Βασικό όριο {privacyMoney(row.baseLimit)} + μεταφορά {privacyMoney(row.carried)}</small>:null}
        {row.projectedDue>0?<small className="budget-forecast-note">Γνωστές εκκρεμείς υποχρεώσεις: {privacyMoney(row.projectedDue)} · προβλεπόμενη χρήση {privacyMoney(row.projectedUsed)} ({row.projectedStatus==='exceeded'?'πιθανή υπέρβαση':row.projectedStatus==='near'?'πλησιάζει το όριο':'εντός ορίου'}). Δεν έχουν καταχωριστεί ως δαπάνες.</small>:null}</div><div className="budget-meter" role="progressbar" aria-label={`Χρήση προϋπολογισμού ${row.scope==='overall'?'συνολικά':categoryPath(row.category,row.subcategory)}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100,Math.round(row.ratio*100))} aria-valuetext={`${Math.round(row.ratio*100)}%`}><i style={{width:`${Math.min(100,row.ratio*100)}%`}}/></div><IconButton aria-label={`Επεξεργασία προϋπολογισμού ${row.scope==='overall'?'συνολικά':categoryPath(row.category,row.subcategory)}`} disabled={blocked} onClick={()=>editBudget(row.id)}><Pencil/></IconButton><IconButton aria-label={`Διαγραφή προϋπολογισμού ${row.scope==='overall'?'συνολικά':categoryPath(row.category,row.subcategory)}`} disabled={blocked} onClick={()=>{mutation.resetError();setBudgetError('');setConfirmDelete((data.state.budgets??[]).find(item=>item.id===row.id)??null)}}><Trash2/></IconButton></article>)}</div>{budgets.length>visibleBudgets.length?<Button type="button" variant="secondary" className="budget-settings-more" disabled={blocked} onClick={()=>setBudgetListLimit(limit=>limit+24)}>Προβολή περισσότερων · {budgets.length-visibleBudgets.length} ακόμη</Button>:null}</>:<div className="empty-inline">Δεν υπάρχουν προϋπολογισμοί για την επιλεγμένη περίοδο.</div>}
      <ConfirmDialog open={Boolean(confirmDelete)} title="Διαγραφή προϋπολογισμού;" description="Το όριο αυτής της περιόδου θα διαγραφεί. Οι καταγεγραμμένες συναλλαγές δεν επηρεάζονται." confirmLabel="Διαγραφή" tone="destructive" busy={busy} error={mutation.error||budgetError} confirmDisabled={unverified} onConfirm={()=>{if(confirmDelete)void deleteBudget(confirmDelete)}} onCancel={()=>{if(!busy)setConfirmDelete(null)}}/>
    </section>
  </div>;
}
