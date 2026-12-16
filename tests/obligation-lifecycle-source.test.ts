import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const loans=readFileSync(new URL('../src/pages/LoansPage.tsx',import.meta.url),'utf8');
const recurring=readFileSync(new URL('../src/pages/RecurringPage.tsx',import.meta.url),'utf8');
const linked=readFileSync(new URL('../src/components/LongTermLoanSummary.tsx',import.meta.url),'utf8');
const rendered=readFileSync(new URL('../scripts/obligation-lifecycle-qa.mjs',import.meta.url),'utf8');
const coordinator=readFileSync(new URL('../scripts/run-rendered-qa.mjs',import.meta.url),'utf8');
const sharedToggleCss=readFileSync(new URL('../src/styles/credit-loans-workspaces.css',import.meta.url),'utf8');

describe('obligation lifecycle hierarchy source contracts',()=>{
  it('separates active and completed loans using existing accounting-derived completion signals',()=>{
    expect(loans).toContain('const gross=loanOutstanding(data,loan,asOf),remaining=loanRemainingInstallments(data,loan,asOf);');
    expect(loans).toContain('if(isExternalLoanLiability(loan)){');
    expect(loans).toContain('const principal=evidencedLoanPrincipal(data,loan,asOf);');
    expect(loans).toContain("return gross<=.005&&remaining===0&&!(principal.status==='known'&&principal.principal>0);");
    expect(loans).toContain('return gross<=.005||(!isSelfLoan(loan)&&remaining<=0);');
    expect(loans).toContain('const activeLoans=sorted.filter(loan=>!isComplete(loan))');
    expect(loans).toContain('const completedLoans=sorted.filter(isComplete)');
    expect(loans).toContain('data-loan-lifecycle={historical?\'completed\':\'active\'}');
  });
  it('removes payment actions from completed loan history while retaining editability and semantic progress',()=>{
    expect(loans).toContain("!historical?<Button type=\"button\" variant=\"primary\" className=\"pay\"");
    expect(loans).toContain('<Button type="button" variant="secondary" onClick={()=>startEdit(loan)}><Pencil');
    expect(loans).toContain('role="progressbar"');
    expect(loans).toContain('aria-valuenow={paid}');
    expect(loans).toContain('data-loan-history');
  });
  it('normalizes native toggle margins so the shared label gap is not inflated by browser defaults',()=>{
    expect(sharedToggleCss).toContain('.toggle-label{display:flex!important;align-items:center;gap:8px!important;grid-column:1/-1;min-height:44px}');
    expect(sharedToggleCss).toContain('label.toggle-label input{flex:none;width:18px;height:18px;min-height:0;padding:0;margin:0}');
  });
  it('keeps active recurring obligations first and collapses inactive history by default',()=>{
    const activeIndex=recurring.indexOf('data-active-recurring');
    const linkedIndex=recurring.indexOf('<LongTermLoanSummary');
    const inactiveIndex=recurring.indexOf('<details className={`panel surface-flat inactive-recurring');
    expect(activeIndex).toBeGreaterThan(-1);
    expect(linkedIndex).toBeGreaterThan(activeIndex);
    expect(inactiveIndex).toBeGreaterThan(linkedIndex);
    expect(recurring).toContain('<details className={`panel surface-flat inactive-recurring ${inactive.length?\'\':\'is-empty\'}`}');
    expect(recurring).toContain('Ενεργοποίηση ${item.name}');
    expect(recurring).toContain('Επεξεργασία ${item.name}');
  });
  it('keeps linked long-term loans on the canonical loan payment path without duplicating records',()=>{
    expect(linked).toContain('activeLongTermLoanObligations(data,asOf)');
    expect(linked).toContain('onPayLoan(loan.id)');
    expect(linked).toContain('data-linked-loan={loan.id}');
    expect(linked).toContain('surface-flat long-term-recurring');
  });
  it('runs dedicated rendered desktop/mobile completed, inactive and extreme lifecycle coverage',()=>{
    expect(coordinator).toContain("path:'scripts/obligation-lifecycle-qa.mjs'");
    expect(rendered).toContain('active loans dominate baseline');
    expect(rendered).toContain('a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING');
    expect(rendered).toContain('tops[0]<tops[1]&&tops[1]<tops[2]');
    expect(rendered).toContain('recurringBaseline.ordered&&recurringBaseline.visualOrder');
    expect(rendered).not.toContain("querySelectorAll('.page-stack>*')");
    expect(rendered).toContain('completing a loan moves it into history without payment CTA');
    expect(rendered).toContain('paused recurring items move into collapsed restorable history');
    expect(rendered).toContain('extreme recurring list remains usable');
    expect(rendered).toContain('loans-completed-history-mobile');
    expect(rendered).toContain('recurring-inactive-history-mobile');
  });
});
