import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(path,'utf8');

describe('shared economic colour consumers',()=>{
  it('uses the same semantic owner on entry and desktop/mobile ledger rows without changing category filters',()=>{
    const quick=read('src/components/QuickAdd.tsx'),tx=read('src/pages/TransactionsPage.tsx');
    expect(quick).toContain('const color=economicColor(kind)');
    expect(quick).toContain('style={intentStyle(k.kind)}');
    expect(tx.match(/style=\{rowEconomicStyle\(r\)\}/g)).toHaveLength(3);
    expect(tx).toContain("'--row-accent':economicColor(row.kind)");
    expect(tx).toContain("categoryLabels(r).includes(category)");
    expect(tx).toContain("displayedCategory=(row:TransactionRow)=>row.kind==='refund'");
    expect(read('src/styles/mobile-finance-presentations.css')).toContain('--mobile-row-accent:var(--row-accent)');
  });

  it('preserves actual kinds in reports and keeps distinct refund labels and payment states',()=>{
    const report=read('src/pages/ReportsPage.tsx');
    expect(report).toContain('kind:semantic.kind,id:');
    expect(report).toContain('kind:group?.own?.kind??event.kind,id:');
    expect(report).toContain('kind={row.kind}');
    expect(report).not.toContain("kind={row.amount>=0?'income':'expense'}");
    expect(report).toContain("row.kind==='refund'?eventKindLabel('refund')");
    expect(report).toContain("fill={economicColor('income')}");
    expect(report).toContain("fill={economicColor('expense')}");
    const recurring=read('src/styles/recurring-approved-target.css');
    expect(recurring).toContain('.recurring-paid{--recurring-state-color:var(--success)}');
    expect(recurring).toContain('.recurring-pending{--recurring-state-color:var(--warning)}');
    expect(recurring).toContain('.recurring-overdue{--recurring-state-color:var(--error)}');
    expect(read('src/components/FinanceIcon.tsx')).toContain('style={color?{color}:undefined}');
    expect(read('src/components/RecurringBrandMark.tsx')).toContain('if(asset&&!failed)return');
    const loans=read('src/pages/LoansPage.tsx');
    expect(loans).toContain("<Landmark style={{color:economicColor('installment')}}/>");
    expect(loans).toContain("className=\"loan-completed-status\" style={{color:'var(--success)'}}");
    expect(read('src/components/LongTermLoanSummary.tsx')).toContain("<Landmark size={18} style={{color:economicColor('installment')}}/>");
    expect(read('src/styles/loans-approved-target.css')).toContain('linear-gradient(90deg,#1287ff 0%,#20a4f3 24%,#6657e8 56%,#8b5cf6 72%,#22c55e 100%)');
  });
});
