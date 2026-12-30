import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const files=['src/pages/SavingsPage.tsx','src/pages/CreditCardPage.tsx','src/pages/LoansPage.tsx','src/pages/RecurringPage.tsx','src/pages/ReportsPage.tsx'];

describe('live summary amount transitions',()=>{
  it.each(files)('%s renders AnimatedAmount for live summaries',(path)=>{
    const source=read(path);
    expect(source).toContain("AnimatedAmount");
    expect(source).toContain("../components/AnimatedAmount");
  });

  it('honors live reduced motion, retargets from committed samples and never animates a privacy reveal (#655 FP-088)',()=>{
    const component=read('src/components/AnimatedAmount.tsx');
    expect(component).toContain('useSyncExternalStore(subscribeReducedMotion,prefersReducedMotion,serverMotionSnapshot)');
    expect(component).toContain("query.addEventListener('change',notify)");
    expect(component).toContain("query.removeEventListener('change',notify)");
    expect(component).toContain('const from=committedDisplay.current');
    expect(component).toContain('Object.is(active.value,value)');
    expect(component).toContain('activeInputs.current={value,hidden,immediate,duration}');
    expect(component).toContain('setDisplay(from)');
    expect(component).toContain('setDisplay(current=>cancelled?current:next)');
    expect(component).not.toContain('previous.current=to');
    expect(component).toContain('immediate||reveal||');
    expect(component).toContain('!Number.isFinite(duration)||duration<=0');
    expect(component).toContain('cancelled=true;cancelAnimationFrame(frame)');
    const runner=read('scripts/content-entrance-qa.mjs');
    expect(runner).toContain("import('/scripts/animated-amount-probe.tsx')");
    expect(runner).toContain('retarget.after<=retarget.before+.01');
    expect(runner).toContain('const samples=[p.numeric()]');
    expect(runner).toContain('retarget.samples?.every');
    expect(runner).toContain('reducedAmount.settled&&reducedAmount.immediate');
    expect(runner).toContain('privacyAmount.masked&&privacyAmount.revealed&&privacyAmount.zeroDuration');
    expect(runner).toContain('__MYFINHUB_AMOUNT_PROBE?.dispose()');
    const probe=read('scripts/animated-amount-probe.tsx');
    expect(probe).toContain('<AnimatedAmount value={value} hidden={hidden} duration={duration}/>');
    expect(probe).toContain('root.unmount()');
  });

  it('keeps historical transaction/payment rows static',()=>{
    const creditHistory=read('src/pages/CreditCardPage.tsx');
    expect(creditHistory).toContain('privacyMoney(creditPurchaseAmount(event)>.005?creditPurchaseAmount(event):event.amount)');
    expect(creditHistory).toContain('creditPurchaseAmount(event)>.005');
    // Historical rows remain static; only true credit-funded share belongs to the card.
    expect(creditHistory).not.toContain('<AnimatedAmount value={event.amount}');
    expect(read('src/pages/RecurringPage.tsx')).toContain('privacyMoney(lastPayment.amount)');
    expect(read('src/pages/ReportsPage.tsx')).toContain('privacyMoney(row.income)');
    const loans=read('src/pages/LoansPage.tsx');
    const lending=read('src/pages/LendingPage.tsx');
    expect(loans).toContain('<StaticAmount hidden={!privacyVisible} value={event.amount}/>');
    expect(loans).not.toContain('<AnimatedAmount hidden={!privacyVisible} value={event.amount}/>');
    for(const expression of ["row.action==='lent'?row.amount:-row.amount",'row.runningOutstanding']){
      const history='<StaticAmount value={'+expression+'} hidden={!privacyVisible}/>';
      expect(lending.split(history)).toHaveLength(3);
      expect(lending).not.toContain(history.replace('StaticAmount','AnimatedAmount'));
    }
    const shared=read('src/components/AnimatedAmount.tsx');
    const staticOwner=shared.slice(shared.indexOf('export function StaticAmount'),shared.indexOf('export function AnimatedAmount'));
    expect(staticOwner).toContain('aria-label="Κρυφό ποσό"');
    expect(staticOwner).toContain('money.format(value)');
    expect(staticOwner).not.toMatch(/use(?:Effect|LayoutEffect|State|SyncExternalStore)|requestAnimationFrame/);
    const motion=read('scripts/content-entrance-qa.mjs');
    expect(motion).toContain('staticHistory.immediate&&staticHistory.masked&&staticHistory.revealed&&staticHistory.stable');
  });

  it('animates the canonical next amount for long-term linked loan obligations',()=>{
    const source=read('src/components/LongTermLoanSummary.tsx');
    expect(source).toContain('AnimatedAmount');
    expect(source).toContain('value={nextAmount}');
  });
});
