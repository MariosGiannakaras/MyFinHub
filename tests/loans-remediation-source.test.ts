import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/LoansPage.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/styles/loans-approved-target.css',import.meta.url),'utf8');
const rendered=readFileSync(new URL('../scripts/loans-remediation-qa.mjs',import.meta.url),'utf8');
const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');

describe('Loans post-v1.4 remediation contracts',()=>{
  it('uses the existing wrapped selected-value primitive for the sort control',()=>{
    expect(page).toContain('<AppSelectInput wrapSelectedLabel aria-label="Κριτήριο ταξινόμησης δόσεων και δανείων"');
    expect(rendered).toContain('complete selected Loans sort label and reachable control');
    expect(rendered).toContain('Loans sort keyboard commits and restores input focus');
  });
  it('covers narrow mobile installment controls and honest completed/empty lifecycle (#649 I09)',()=>{
    const workflow=readFileSync(new URL('../.github/workflows/fb-focused-rendered-qa.yml',import.meta.url),'utf8');
    expect(qa).toContain("params.get('state')==='loans-completed'");
    expect(qa).toContain("paidCount:params.get('state')==='loans-completed'?120:60");
    expect(rendered).toContain('for(const [width,height] of [[375,812],[320,700]])');
    expect(rendered).toContain('loans-long-mobile-${width}');
    expect(rendered).toContain('loans-mobile-actions-320');
    expect(rendered).toContain('activeVisible.visible');
    expect(rendered).toContain('actionVisible.visible');
    expect(rendered).toContain('loans-empty-mobile-320');
    expect(rendered).toContain('loans-completed-mobile-320');
    expect(rendered).toContain('completedVisible.visible');
    expect(rendered).toContain("mobile.touch.every(size=>size>=40)");
    expect(rendered).toContain("completed.found&&completed.expanded&&completed.active===0");
    expect(workflow).toContain('<!-- run-649-loans-qa -->');
    expect(workflow).toContain("'loans-remediation'");
  });

  it('uses proportional capped progress rather than comparing visual index directly with paid installments',()=>{
    expect(page).toContain('loanVisualInstallmentProgress(loan.installments,paid)');
    expect(page).toContain('data-visual-segments={visualProgress.segments}');
    expect(page).toContain('data-visual-paid={visualProgress.paidSegments}');
    expect(page).not.toContain("Array.from({length:Math.min(loan.installments,60)}");
    expect(page).not.toContain("className={index<paid?'paid':''}");
  });

  it('renders a future linked installment without changing the current paid count',()=>{
    expect(qa).toContain("params.get('state')==='loans-future'");
    expect(qa).toContain("date:'2026-08-29'");
    expect(rendered).toContain("await navigate('loans-future')");
    expect(rendered).toContain('future loan installment must not change current paid count');
    expect(rendered).toContain('loans-future-installment-ignored');
  });
  it('bounds the internal desktop reading measure without recompressing loan cards',()=>{
    expect(css.match(/width:min\(100%,1320px\)/g)?.length).toBeGreaterThanOrEqual(4);
    expect(css).toContain('min-height:208px');
    expect(css).toContain('grid-template-areas:');
    expect(css).toContain('"meta actions"');
  });

  it('raises secondary contrast while keeping zero completed history subordinate',()=>{
    expect(css).toContain('color:var(--text-secondary)');
    expect(css).toContain('.loan-history.is-empty{min-height:52px');
    expect(css).toContain('.loan-history.is-empty>summary{min-height:50px;margin-bottom:0}');
    expect(css).toContain('.loan-history.is-empty>summary b{display:none}');
    expect(page).toContain("loan-history ${completedLoans.length?'':'is-empty'}");
  });

  it('keeps the progress warning explicit without duplicating the full header explanation',()=>{
    expect(page).toContain('Η πρόοδος βασίζεται μόνο σε καταχωρισμένες πληρωμές.');
    expect(page).toContain('Δεν δημιουργούνται αυτόματες πληρωμές ή έξοδα.');
    expect(css).toContain('.loan-progress-note{min-height:48px');
    expect(css).toContain('background:transparent;box-shadow:none');
  });
});
