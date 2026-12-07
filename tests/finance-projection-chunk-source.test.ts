import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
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
    const ast=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
    for(const node of ast.statements){
      if(!ts.isImportDeclaration(node)&&!ts.isExportDeclaration(node))continue;
      if(!node.moduleSpecifier||!ts.isStringLiteral(node.moduleSpecifier))continue;
      if(ts.isImportDeclaration(node)){
        const clause=node.importClause;
        if(clause?.isTypeOnly)continue;
        if(clause&&!clause.name&&clause.namedBindings&&ts.isNamedImports(clause.namedBindings)&&clause.namedBindings.elements.every(item=>item.isTypeOnly))continue;
      }else if(node.isTypeOnly||(node.exportClause&&ts.isNamedExports(node.exportClause)&&node.exportClause.elements.every(item=>item.isTypeOnly)))continue;
      const specifier=node.moduleSpecifier.text;
      if(!specifier.startsWith('.'))continue;
      const stem=resolve(dirname(file),specifier.replace(/\.js$/,''));
      const dependency=[stem+'.ts',stem+'.tsx',resolve(stem,'index.ts'),resolve(stem,'index.tsx')].find(existsSync);
      if(dependency)visit(dependency);
    }
  };
  visit(resolve(root,entry));return seen;
}

describe('finance projection eager bundle boundary',()=>{
  it('keeps canonical finance mutation and migration eager but route-only reporting/review projections lazy',()=>{
    const eager=eagerModules('src/main.tsx');
    expect(eager.has(resolve(root,'src/lib/domain.ts'))).toBe(true);
    expect(eager.has(projection)).toBe(false);
    for(const entry of ['src/pages/DashboardPage.tsx','src/pages/ReportsPage.tsx','src/components/LegacyConfirmationPanel.tsx','src/components/QuickAdd.tsx'])
      expect(eagerModules(entry).has(projection)).toBe(true);
  });
  it('retains the existing hard initial JS ceiling',()=>{
    expect(readFileSync(resolve(root,'scripts/bundle-budget.mjs'),'utf8')).toContain('raw:528*1024,gzip:165*1024');
  });
});
