import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectSource, loadAuditCompiler, scanTree } from './clean-code-source-scan.mjs';

import { moduleSpecifiers } from './runtime-module-specifiers.mjs';

const ts=loadAuditCompiler();

test('shares AST runtime edges with cycle and eager bundle guards',()=>{
  const source=[
    "import type { A } from './types';",
    "import { type B } from './types-only';",
    "import './side'; import { C } from './inline';",
    "export * as NS from './namespace';",
    "export { type D } from './type-export';",
    "const load=()=>import('./lazy',{with:{type:'json'}});",
    "const text=\"import('./not-a-call')\";",
    "const cjs=require('./common');",
    "const computed=import(name);",
  ].join('\n');
  const r=inspectSource(ts,'src/fixture.ts',source);
  assert.deepEqual(r.parseDiagnostics,[]);
  assert.deepEqual(r.staticEdges,['./inline','./namespace','./side']);
  assert.deepEqual(r.dynamicEdges,['./lazy']);
  assert.deepEqual(r.requireEdges,['./common']);
  assert.deepEqual(moduleSpecifiers(source,{includeDynamic:false}).sort(),r.staticEdges);
  assert.deepEqual(moduleSpecifiers(source).sort(),[...r.staticEdges,...r.dynamicEdges].sort());
  assert.deepEqual(r.signals,[{kind:'nonliteral-dynamic-import',line:9}]);
});

test('ignores type queries and lexical lookalikes; rejects malformed syntax',()=>{
  const source=[
    "type Review=import('./lib/eventDeletionImpact').EventDeletionReview;",
    "type Value=typeof import('./type-query').value;",
    "const note=\"import('./not-a-call')\";",
    "const pattern=/import\\('ignored'\\)/;",
    "export * as NS from './namespace';",
    "const lazy=import('./lazy',{with:{type:'json'}});",
    "import legacy=require('./legacy');",
    "import type Legacy=require('./types');",
    "import {type as actual} from './actual';",
    "import {} from './empty';",
    "export type * from './only-types';",
    "export {} from './empty-export';",
    "const view=<div>{import('./inside-jsx')}</div>;",
  ].join('\n');
  const expected=['./namespace','./lazy','./legacy','./actual','./empty','./empty-export','./inside-jsx'].sort();
  assert.deepEqual(moduleSpecifiers(source,{fileName:'fixture.tsx'}).sort(),expected);
  assert.deepEqual(moduleSpecifiers(source,{fileName:'fixture.tsx',includeDynamic:false}).sort(),expected.filter(value=>!['./lazy','./inside-jsx'].includes(value)));
  assert.throws(()=>moduleSpecifiers('const = ;'),/parse diagnostics/);
});

test('reports review signals and keeps nested function complexity independent',()=>{
  const source='function outer(x:any){\n  if(x){\n    const nested=()=>x?1:0;\n    try{x!.a}catch{}\n  }\n}';
  const r=inspectSource(ts,'src/fixture.ts',source);
  assert.deepEqual(r.parseDiagnostics,[]);
  assert.deepEqual(r.functions.map(f=>[f.name,f.decisionEstimate,f.parameters]),[['outer',3,1],['nested',2,0]]);
  assert.deepEqual(r.signals.map(s=>s.kind),['explicit-any','non-null-assertion','empty-catch']);
  assert.ok(r.functions[0].controlNesting>r.functions[1].controlNesting);
  assert.ok(inspectSource(ts,'src/bad.ts','const = ;').parseDiagnostics.length>0);
});

test('scans exact tracked source blobs and accounts for every non-source entry',t=>{
  const root=mkdtempSync(join(tmpdir(),'myfinhub-source-scan-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
  git('init','-q');git('config','user.name','Audit fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');
  for(const [path,source] of [['src/a.ts','export const a=1;'],['desktop/main.cjs',"require('./other');"],['root.mts','export const b=2;'],['src/styles.css','a{color:red}'],['data.json','{}']]){
    const file=join(root,path);mkdirSync(dirname(file),{recursive:true});writeFileSync(file,source);
  }
  git('add','--all');git('commit','-qm','fixture');
  const first=scanTree(root,'HEAD',ts);
  assert.equal(first.totals.tracked,5);assert.equal(first.totals.scanned,3);assert.equal(first.totals.other,2);
  assert.deepEqual(first.otherExtensions,{'.json':1,'.css':1});
  writeFileSync(join(root,'src/a.ts'),'const = ;');writeFileSync(join(root,'untracked.ts'),'const = ;');
  assert.deepEqual(scanTree(root,'HEAD',ts),first);
  assert.throws(()=>scanTree(root,'not-a-real-ref',ts));
  git('add','src/a.ts');git('commit','-qm','invalid syntax fixture');
  const cli=fileURLToPath(new URL('./clean-code-source-scan.mjs',import.meta.url));
  const result=spawnSync(process.execPath,[cli],{cwd:root,encoding:'utf8'});
  assert.equal(result.status,1,result.stderr);
  assert.ok(JSON.parse(result.stdout).totals.parseDiagnostics>0);
});
