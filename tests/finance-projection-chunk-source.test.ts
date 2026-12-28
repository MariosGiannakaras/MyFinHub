import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { moduleSpecifiers } from '../scripts/runtime-module-specifiers.mjs';
import { describe, expect, it } from 'vitest';

const root=fileURLToPath(new URL('../',import.meta.url));
const projection=resolve(root,'src/lib/financeProjections.ts');

// Follow only static runtime imports/re-exports. Dynamic imports and type-only
// edges do not put a route module in the initial application dependency graph.
function eagerModules(entry:string){
  const seen=new Set<string>();
  const visit=(file:string)=>{
    if(seen.has(file))return;
    seen.add(file);
    for(const specifier of moduleSpecifiers(readFileSync(file,'utf8'),{includeDynamic:false,fileName:file})){
      if(!specifier.startsWith('.'))continue;
      const stem=resolve(dirname(file),specifier.replace(/\.js$/,''));
      const dependency=[stem+'.ts',stem+'.tsx',resolve(stem,'index.ts'),resolve(stem,'index.tsx')].find(existsSync);
      if(dependency)visit(dependency);
    }
  };
  visit(resolve(root,entry));return seen;
}

describe('finance projection eager bundle boundary',()=>{
  it('distinguishes lazy and type-only imports from eager runtime edges using the shared cycle parser',()=>{
    const source=[
      "import type { A } from './types';",
      "import { type B } from './types-only';",
      "import { type C, D } from './mixed';",
      "import './side-effect';",
      "export { E } from './re-export';",
      "export { type F } from './type-export';",
      "const load=()=>import('./lazy');",
      "// import Ignored from './comment';",
    ].join('\n');
    const staticEdges=['./mixed','./re-export','./side-effect'].sort();
    expect(moduleSpecifiers(source,{includeDynamic:false}).sort()).toEqual(staticEdges);
    expect(moduleSpecifiers(source).sort()).toEqual([...staticEdges,'./lazy'].sort());
  });
  it('keeps canonical finance mutation and migration eager but route-only reporting/review projections lazy',()=>{
    const eager=eagerModules('src/main.tsx');
    expect(eager.has(resolve(root,'src/lib/domain.ts'))).toBe(true);
    expect(eager.has(projection)).toBe(false);
    for(const entry of ['src/pages/DashboardPage.tsx','src/pages/ReportsPage.tsx','src/components/LegacyConfirmationPanel.tsx','src/components/QuickAdd.tsx'])
      expect(eagerModules(entry).has(projection)).toBe(true);
  });
  it('keeps dated loan principal projection outside bootstrap while preserving canonical event validation',()=>{
    const eager=eagerModules('src/main.tsx');
    const principal=resolve(root,'src/lib/loanPrincipalEvidence.ts');
    expect(eager.has(resolve(root,'src/lib/loanLiabilityContract.ts'))).toBe(true);
    expect(eager.has(principal)).toBe(false);
    expect(eagerModules('src/pages/LoansPage.tsx').has(principal)).toBe(true);
    expect(eagerModules('src/components/ContextualQuickAdd.tsx').has(principal)).toBe(true);
    expect(eagerModules('server/validation.ts').has(principal)).toBe(true);
  });
  it('keeps recurring correction controls outside the bootstrap runtime graph',()=>{
    const correction=resolve(root,'src/lib/recurringCycleEdit.ts');
    expect(eagerModules('src/main.tsx').has(correction)).toBe(false);
    expect(eagerModules('src/components/QuickAdd.tsx').has(correction)).toBe(true);
    expect(eagerModules('src/components/ContextualQuickAdd.tsx').has(correction)).toBe(true);
  });
  it('keeps the complete financial position projection in its lazy reporting consumers',()=>{
    const position=resolve(root,'src/lib/financialPosition.ts');
    expect(eagerModules('src/main.tsx').has(position)).toBe(false);
    expect(eagerModules('src/pages/DashboardPage.tsx').has(position)).toBe(true);
    expect(eagerModules('src/pages/ReportsPage.tsx').has(position)).toBe(true);
  });
  it('keeps read-only lending and credit statement views outside bootstrap while retaining shared posting and snapshot rules',()=>{
    const eager=eagerModules('src/main.tsx');
    expect(eager.has(resolve(root,'src/lib/lending.ts'))).toBe(false);
    expect(eager.has(resolve(root,'src/lib/creditStatements.ts'))).toBe(false);
    expect(eager.has(resolve(root,'src/lib/legacyLendingSnapshot.ts'))).toBe(true);
    expect(eager.has(resolve(root,'src/lib/creditStatementPosting.ts'))).toBe(true);
    expect(eagerModules('src/pages/LendingPage.tsx').has(resolve(root,'src/lib/lending.ts'))).toBe(true);
    expect(eagerModules('src/pages/CreditCardPage.tsx').has(resolve(root,'src/lib/creditStatements.ts'))).toBe(true);
  });
  it('loads card lifecycle projections only for the already asynchronous card actions and routes',()=>{
    expect(eagerModules('src/main.tsx').has(resolve(root,'src/lib/cards.ts'))).toBe(false);
    expect(eagerModules('src/pages/CardsPage.tsx').has(resolve(root,'src/lib/cards.ts'))).toBe(true);
    expect(eagerModules('src/pages/CreditCardPage.tsx').has(resolve(root,'src/lib/cards.ts'))).toBe(true);
    const app=readFileSync(resolve(root,'src/App.tsx'),'utf8');
    expect(app).toContain("const {archiveCardRecord}=await import('./lib/cards')");
    expect(app).toContain("const {canPermanentlyDeleteCreditCard,withCardSecretCleanupPending}=await import('./lib/cards')");
    expect(app.indexOf('await finance.updateDurably(current=>withCardSecretCleanupPending')).toBeLessThan(app.indexOf('await runCardCleanup(card.id)'));
  });
  it('keeps expense analysis and its mutation owner outside bootstrap',()=>{
    const analysis=resolve(root,'src/lib/expenseAnalysis.ts');
    expect(eagerModules('src/main.tsx').has(analysis)).toBe(false);
    expect(eagerModules('src/pages/ReportsPage.tsx').has(analysis)).toBe(true);
    expect(readFileSync(resolve(root,'src/App.tsx'),'utf8')).toContain("await import('./lib/expenseAnalysis')");
  });
  it('retains the existing hard initial JS ceiling',()=>{
    expect(readFileSync(resolve(root,'scripts/bundle-budget.mjs'),'utf8')).toContain('raw:528*1024,gzip:165*1024');
  });
});
