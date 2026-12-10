import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
import {eventDeletionImpact} from '../src/lib/eventDeletionImpact.js';
import {qaFinanceData} from '../src/qaFixture.js';
import {createEvent} from '../src/lib/domain.js';
const read=(path:string)=>readFileSync(path,'utf8');
describe('Antigravity individual finance mutations',()=>{
  it('uses the same synchronous in-flight and uncertain-receipt lock in each route',()=>{
    const hook=read('src/hooks/useDurableConfirmation.ts');
    expect(hook).toContain('if(inFlight.current||blocked.current)return false');
    expect(hook.indexOf('inFlight.current=true')).toBeLessThan(hook.indexOf('await operation()'));
    expect(hook).toContain('blocked.current=true;setUnverified(true)');
    expect(hook).toContain('if(!blocked.current&&!inFlight.current)setError');
    const dialog=read('src/components/ConfirmDialog.tsx');
    expect(dialog).toContain('if(!busy&&!confirmDisabled)onConfirm()');
    expect(dialog).toContain('disabled={busy||confirmDisabled}');
    for(const page of ['Loans','Lending','Recurring','Savings','CreditCard','Transactions']){
      const ui=read('src/pages/'+page+'Page.tsx');
      expect(ui).toContain('useDurableConfirmation()');
      expect(ui).toContain('confirmDisabled={deletion.unverified}');
      expect(ui).toContain('deletion.run(');
    }
    const savings=read('src/pages/SavingsPage.tsx');
    expect(savings.indexOf('data-savings-period-history')).toBeGreaterThan(savings.indexOf("renderGoals('mobile')"));
    const lending=read('src/pages/LendingPage.tsx');
    expect(lending.match(/renderHistoryActions\(row\)/g)?.length).toBe(2);
  });
  it('discloses linked financial effects without changing the state',()=>{
    const data=qaFinanceData();
    const principal=createEvent({kind:'transfer',date:'2026-08-15',amount:10,note:'',fromAccountId:'piraeus-payroll',toAccountId:'cash'});
    const fee={...createEvent({kind:'expense',date:principal.date,amount:1,note:'',accountId:'piraeus-payroll'}),feeForEventId:principal.id};
    data.state.events=[principal,fee];
    expect(eventDeletionImpact(data,principal.id)).toContain('προμήθεια');
    expect(eventDeletionImpact(data,fee.id)).toContain('μόνο η προμήθεια');
    data.state.events=[{...principal,sharedPurchaseGroupId:principal.id}];
    expect(eventDeletionImpact(data,principal.id)).toContain('συνδεδεμένα μέρη');
  });
});
