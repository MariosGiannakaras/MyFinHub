import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
describe('receipt-safe metadata edits',()=>{
  it('uses a single synchronous receipt lock for budget save, copy and delete; retains failed confirmation',()=>{
    const source=read('src/components/BudgetRuleSettings.tsx');
    for(const action of ['onCopyPreviousBudgets(previousMonth,month)','onUpsertBudget(next,expected)','onDeleteBudget(expected)'])expect(source).toContain('await mutation.run(()=>'+action);
    expect(source).toContain('const blocked=busy||unverified');
    expect(source).toContain('confirmDisabled={unverified}');
    expect(source).toContain('error={mutation.error||budgetError}');
    expect(source).toContain('parseMoneyInputAmount(budgetAmount)');
    expect(source).toContain('parseMoneyInputAmount(budgetAlert)');
    expect(source).not.toContain('Number(budgetAmount');
  });
  it('prevalidates counterparty operations and awaits durable receipts before clearing state',()=>{
    const source=read('src/components/CounterpartyDirectorySettings.tsx');
    for(const action of ['onSave(record,original)','onDelete(deleteTarget)','onMerge(mergeConfirm)'])expect(source).toContain('await mutation.run(()=>'+action);
    for(const validate of ['withCounterparty(data,record,original)','withoutUnusedCounterparty(data,deleteTarget.id,deleteTarget)','mergeCounterparties(data,source.id,target.id,undefined,mergeConfirm)'])expect(source).toContain('try{'+validate);
    expect(source).toContain('const blocked=busy||unverified');
    expect(source.match(/confirmDisabled=\{unverified\}/g)).toHaveLength(2);
    expect(source).toContain('if(editingId===source.id||editingId===target.id)clear()');
  });
});

it('uses one shared receipt lock for bank creation, rename and deletion with no optimistic fallback',()=>{
  const cards=read('src/pages/CardsPage.tsx');
  expect(cards).toContain('const bankMutation=useDurableConfirmation()');
  expect(cards.match(/await bankMutation.run\(\(\)=>onFinanceDurably\(recipe\)/g)).toHaveLength(2);
  expect(cards).toContain('const bankBlocked=bankBusy||bankUnverified');
  expect(cards).toContain('confirmDisabled={bankUnverified}');
  expect(cards).not.toContain('onUpsertBank');
  expect(read('src/App.tsx')).toContain('onFinanceDurably={finance.updateDurably}');
});
