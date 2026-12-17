import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/RecurringPage.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/styles/recurring-approved-target.css',import.meta.url),'utf8');

describe('Recurring post-v1.4 remediation contracts',()=>{
  it('bounds the approved desktop summary and obligations workspace',()=>{
    const geometry=readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8');
    expect(geometry).toContain('@media(min-width:1100px){.savings-page,.recurring-approved-page{width:min(100%,1500px);margin-inline:auto}}');
    expect(geometry).toContain('.recurring-wide-split{grid-template-columns:minmax(0,1500px) minmax(0,1fr)}');
    expect(page).toContain('className="recurring-primary"');
    expect(page).toContain('className="recurring-history"');
    expect(css).toContain('margin-top:-3px');
    expect(css).toContain('.recurring-active-workspace:has(+.long-term-recurring){margin-bottom:-12px');
  });

  it('gives AnimatedAmount the same summary-value hierarchy as the date metric',()=>{
    expect(css).toContain('.recurring-summary-card>div>b .animated-amount{font:inherit;letter-spacing:inherit}');
    expect(css).toContain('font-size:27px');
    expect(css).toContain('.recurring-summary-card{min-height:94px');
    expect(readFileSync(new URL('../src/pages/RecurringCompletion.css',import.meta.url),'utf8')).toContain('@container(min-width:700px){.recurring-paid-history>article');
  });

  it('keeps Payment primary while management/navigation controls stay secondary',()=>{
    expect(page).toContain('className="pay-action"');
    expect(page).toContain('variant="primary" className="mobile-pay-action"');
    expect(page).toContain('Εκτίμηση · όχι πραγματική πληρωμή');
    expect(page).toContain('Εκτίμηση · όχι πληρωμή');
    expect(page).toContain('variant="primary"');
    expect(page.match(/<IconButton type="button" aria-label=/g)?.length).toBeGreaterThanOrEqual(5);
    expect(css).toContain('.recurring-workspace-table .recurring-actions button:not(.save-button){--control-gradient:transparent;--control-border:transparent;--ink:var(--text-secondary);--shadow-soft:none;');
    expect(css).toContain('.recurring-actions .pay-action{min-width:84px;min-height:38px');
    expect(css).not.toContain('.recurring-actions .pay-action{--control-gradient:');
    expect(css).toContain('.linked-loan-open{color:var(--text-secondary)}');
  });

  it('removes repeated cadence from the next-payment helper while preserving schedule facts',()=>{
    expect(page).toContain("filter(Boolean).join(' · ')||'Χωρίς πρόσθετα στοιχεία'");
    const desktopNext=page.slice(page.indexOf('recurringPaymentGroups(desktopUpcoming).map'),page.indexOf('desktop-recurring-more'));
    expect(desktopNext.match(/recurringCadenceLabel\(item\)/g)?.length).toBe(1);
    expect(desktopNext).toContain('Συνήθης ημέρα');
    expect(desktopNext).toContain('Τελευταία πληρωμή');
    expect(page).toContain('recurringPaymentOrder(data,asOf)');
    expect(page).not.toContain('recurringGroups.map');
    expect(desktopNext).toContain('privacyMoney(lastPayment.amount)');
    expect(desktopNext).toContain('Λήξη/ανανέωση');
  });

  it('keeps actual history and estimated obligations separate and chronologically ordered',()=>{
    expect(page).toContain('recurringPaymentHistory(data,asOf)');
    expect(page).toContain('data-recurring-payment-date={payment.date}');
    expect(page).toContain('data-payment-group={group.state}');
    expect(page).toContain('data-payment-state={group.state}');
    expect(page).toContain('recurringPaymentGroups(mobileUpcoming).map');
    expect(page).toContain("data-payment-state={!paymentConfirmed?'unverified':payment.recurringCycle?.settled===false?'partial':'paid'}");
    expect(css).toContain('[data-payment-state=overdue]{--payment-state:var(--error)}');
    expect(css).toContain('[data-payment-state=paid]{--payment-state:var(--success)}');
    expect(page).toContain('periodHistory.reduce((sum,row)=>sum+moneyToCents(row.payment.amount),0)');
    expect(page).toContain('data-payment-order={overdueDate??nextDate');
    expect(page).toContain('recurring-cycle-metrics');
    expect(page).toContain('Προς πληρωμή · μήνας');
    expect(page).toContain('Ληξιπρόθεσμα · εκτίμηση');
    expect(page).toContain('pendingCents+overdueCents');
    expect(page).toContain("paymentConfirmed?'recurring-paid':undefined");
    expect(page).toContain("paymentConfirmed&&lastPayment.recurringCycle?.settled!==false?'recurring-paid':undefined");
    expect(page).toContain("paymentConfirmed&&payment.recurringCycle?.settled!==false?'recurring-paid':undefined");
    expect(page).toContain('edit.priceHistory?.find(entry=>entry.effectiveDate===effectiveDate)');
    expect(page).toContain("financeState.saveState==='saved'&&!financeState.savePending");
    expect(page).toContain('privacyMoney(payment.amount)');
    expect(page).toContain('Ισχύς τιμής από');
    expect(page).toContain('recordRecurringPrice(base,');
    expect(page).toContain('recurringPriceAt(item,nextDate??asOf)');
    expect(page).toContain('Άγνωστο ποσό');
    expect(page).toContain('γνωστό μέρος');
  });

  it('prevents real amount text from overflowing into lifecycle controls',()=>{
    const base=readFileSync(new URL('../src/styles/recurring-operations-workspace.css',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../scripts/recurring-remediation-qa.mjs',import.meta.url),'utf8');
    expect(base).toContain('.recurring-workspace-table td>small,.recurring-workspace-table td.amount>b{white-space:normal;overflow-wrap:anywhere}');
    expect(css).toContain('@media(min-width:681px)');
    expect(css).toContain('.recurring-approved-table-wrap{overflow:auto;');
    const completion=readFileSync(new URL('../src/pages/RecurringCompletion.css',import.meta.url),'utf8');
    expect(completion).toContain('@container(max-width:649px){.recurring-approved-table-wrap{display:none}.mobile-recurring-list{display:grid}');
    expect(completion).toContain('.mobile-recurring-more{display:none!important}');
    expect(page).toContain('role="region" aria-label="Πίνακας ενεργών παγίων"');
    expect(page).toContain('data-compact-metrics');
    expect(readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8')).toContain('[data-compact-workspace]{gap:12px}');
    expect(base).not.toContain('min-width:1040px');
    expect(css).toContain('.recurring-workspace-table{width:100%;min-width:780px;table-layout:fixed;');
    expect(readFileSync(new URL('../scripts/ui-ux-hardening-qa.mjs',import.meta.url),'utf8')).toContain('recurring measured density');
    expect(qa).toContain('b.right>wrap.right+1');
    expect(base).toContain('gap:5px;flex-wrap:wrap');
    expect(qa).toContain('textRects.some(rect=>!fits(rect,a)||buttons.some(button=>overlaps(rect,button)))');
    expect(qa).toContain('tablet scroll reaches full action cell');
    expect(qa).toContain('const singleRow=contentWidth>=700');
    expect(qa).toContain('lanes.slice(i+1).every(other=>!overlaps(lane,other))');
    expect(qa).toContain('contained&&separated&&arrangement&&textFits&&controlsFit&&logoFits');
    expect(qa).toContain("await shot('recurring-paid-history-'+theme+'-'+label)");
    const focused=readFileSync(new URL('../.github/workflows/fb-focused-rendered-qa.yml',import.meta.url),'utf8');
    expect(focused).toContain("<!-- run-recurring-history-layout-qa -->");
    expect(focused).toContain("'recurring-remediation' ||");
  });
  it('makes zero inactive history visually subordinate and improves secondary contrast',()=>{
    expect(page).toContain("inactive-recurring ${inactive.length?'':'is-empty'}");
    expect(css).toContain('@media(min-width:681px){\n  .recurring-history>.inactive-recurring{min-height:56px');
    expect(css).toContain('.inactive-recurring.is-empty{min-height:50px');
    expect(css).toContain('.inactive-recurring.is-empty>summary{min-height:48px;margin-bottom:0}');
    expect(css).toContain('.inactive-recurring.is-empty>summary small{display:none}');
    expect(css).toContain('color:var(--text-secondary)');
  });
  it('keeps management chrome off the shared primary payment button',()=>{
    expect(css).toContain('.recurring-actions button:not(.save-button)');
    expect(css).toContain('.recurring-actions .pay-action{min-width:84px;min-height:38px');
    expect(css).not.toContain('.recurring-actions .pay-action{--control-gradient:');
  });
});
