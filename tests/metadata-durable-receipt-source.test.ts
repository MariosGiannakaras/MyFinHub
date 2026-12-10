import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
describe('receipt-safe metadata edits',()=>{
  it('uses a single synchronous receipt lock for budget save, copy and delete; retains failed confirmation',()=>{
    const source=read('src/components/BudgetRuleSettings.tsx');
    for(const action of ['onCopyPreviousBudgets(previousMonth,month)','onUpsertBudget(next)','onDeleteBudget(id)'])expect(source).toContain('await mutation.run(()=>'+action);
    expect(source).toContain('const blocked=busy||unverified');
    expect(source).toContain('confirmDisabled={unverified}');
    expect(source).toContain('error={mutation.error}');
    expect(source).toContain('parseMoneyInputAmount(budgetAmount)');
    expect(source).toContain('parseMoneyInputAmount(budgetAlert)');
    expect(source).not.toContain('Number(budgetAmount');
  });
  it('prevalidates counterparty operations and awaits durable receipts before clearing state',()=>{
    const source=read('src/components/CounterpartyDirectorySettings.tsx');
    for(const action of ['onSave(record)','onDelete(deleteTarget.id)','onMerge(sourceRecord.id,mergeTarget)'])expect(source).toContain('await mutation.run(()=>'+action);
    for(const validate of ['withCounterparty(data,record)','withoutUnusedCounterparty(data,deleteTarget.id)','mergeCounterparties(data,sourceRecord.id,mergeTarget)'])expect(source).toContain('try{'+validate);
    expect(source).toContain('const blocked=busy||unverified');
    expect(source.match(/confirmDisabled=\{unverified\}/g)).toHaveLength(2);
    expect(source).toContain('if(editingId===sourceRecord.id||editingId===mergeTarget)clear()');
  });
});
