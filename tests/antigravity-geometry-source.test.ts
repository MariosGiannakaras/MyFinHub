import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(path,'utf8');
describe('Antigravity geometry reconciliation',()=>{
  it('uses shared provider and matching physical card tone treatment without a dark-only control fork',()=>{
    const provider=read('src/components/AccountManagementProvider.css'),physical=read('src/styles/cards-prototype-presentation.css'),stack=read('src/styles/canonical-credit-card-stack-3.css');
    expect(provider).toContain('border:1px solid var(--border-subtle);border-radius:12px;background:var(--surface-inset)');
    expect(provider).not.toContain('.account-management-modal.is-edit .account-management-provider-preview{');
    expect(physical).toContain('#myfinhub-card-stack .card-piraeus-yellow,.r-card-piraeus-yellow{--card-muted:rgba(11,56,82,.85)}');
    expect(physical).toContain('#myfinhub-card-stack .card-piraeus-virtual,.r-card-piraeus-virtual{--card-muted:rgba(11,56,82,.82)}');
    expect(stack).not.toContain('--card-muted:rgba(11,56,82,');
    expect(read('src/styles/cards-v15-presentation.css')).not.toContain('html[data-theme="dark"] .bank-column-head .bank-add-btn');
  });
  it('keeps shell backdrop in the sticky gap, limits sticky details to usable heights and wraps financial values',()=>{
    expect(read('src/styles/shell-navigation-foundations.css')).toContain('inset:-14px 0 auto;height:14px;background:var(--canvas);z-index:-1;pointer-events:none');
    expect(read('src/styles/transactions-approved.css')).toContain('@media(min-width:1181px) and (min-height:480px){.transactions-detail-panel{position:sticky;top:88px;align-self:start;min-height:0;max-height:calc(100dvh - 104px);overflow-y:auto}}');
    expect(read('src/styles/credit-approved-target.css')).toContain('small.credit-limit-inline{display:flex;align-items:center;gap:6px;flex-wrap:wrap;overflow-wrap:anywhere}');
    expect(read('src/styles/savings-desktop-composition.css')).toContain('.savings-route-target :is(b,small,em){min-width:0;white-space:normal;overflow-wrap:anywhere}');
    expect(read('src/styles/loans-approved-target.css')).not.toContain('width:min(100%,1368px)');
  });
  it('keeps advisory payoff output private and requires exact positive money without coercion',()=>{
    const credit=read('src/pages/CreditCardPage.tsx');
    expect(credit).toContain('const scenarioPayment=parseMoneyInputAmount(payoffText)');
    expect(credit).toContain('const payoff=privacyVisible&&card&&currentRate&&debt>0&&scenarioPayment!==null&&scenarioPayment>0?');
    expect(credit).toContain('Εμφάνισε τα ποσά για να δεις την ενδεικτική πρόβλεψη.');
    expect(credit).not.toContain("Number(payoffText.replace");
  });
});

it('stages actual viewport, source-name, privacy and container-width checks in existing browser suites',()=>{
  expect(read('scripts/credit-statements-qa.mjs')).toContain('masked payoff excludes derived duration and feasibility');
  expect(read('scripts/credit-statements-qa.mjs')).toContain('long actual credit limit and editor remain contained');
  expect(read('scripts/reports-visual-qa.mjs')).toContain('analysis allocation controls fit actual container width');
  expect(read('scripts/savings-remediation-qa.mjs')).toContain('full configured account name and route amounts remain visible');
  expect(read('scripts/legacy-transaction-management-qa.mjs')).toContain('short desktop detail and shell gap remain bounded');
});
