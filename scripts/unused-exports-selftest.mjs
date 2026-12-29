import {test} from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import {loadAuditCompiler} from './runtime-module-specifiers.mjs';
import {inspectUnusedExports} from './unused-exports.mjs';
const ts=loadAuditCompiler(),root=path.resolve('synthetic-export-fixture');
function scan(sources,candidates){
  return inspectUnusedExports(ts,root,new Map(Object.entries(sources).map(([name,value])=>[path.join(root,name),value])),new Set(candidates.map(name=>path.join(root,name))));
}
test('accounts for multi-declarations, nested bindings, named aliases and type-only references',()=>{
  const result=scan({
    'src/a.ts':'export const a=1,b=2; export const {x:used,y:dead,nested:{z}}={x:1,y:2,nested:{z:3}}; export type Shape={v:number}; export default function main(){}',
    'src/consumer.ts':"import main,{a,used,z,type Shape} from './a.js'; const value:Shape={v:a+used+z}; main();",
  },['src/a.ts']);
  assert.deepEqual(result.findings,[{path:'src/a.ts',name:'b'},{path:'src/a.ts',name:'dead'}]);
});
test('does not confuse comments, fixture strings, regexes and type-query members with whole-module consumption',()=>{
  const result=scan({
    'src/a.ts':'export const used=1,dead=2; export type Shape={x:number};',
    'tests/fixture.ts':"// import {dead} from '../src/a';\nconst fake=\"import('../src/a.js')\"; const re=/import\\('fake'\\)/; type T=import('../src/a.js').Shape; type V=typeof import('../src/a.js').used;",
  },['src/a.ts']);
  assert.deepEqual(result.findings,[{path:'src/a.ts',name:'dead'}]);
  assert.equal(result.dynamicReview.length,0);
});
test('handles re-export aliases, namespace/dynamic use, JS, emitted MTS and queried root paths',()=>{
  const result=scan({
    'src/a.js':'export const value=1; export const unused=2;',
    'src/barrel.ts':"export {value as alias} from './a.js';",
    'src/m.mts':'export const item=1;',
    'src/query.ts':'export const used=1;',
    'tests/use.ts':"import {alias} from '../src/barrel'; const m=await import('../src/m.mjs'); const q=require('/src/query.ts?test');",
    'api/route.ts':'export default function handle(){}; export const config={};',
  },['src/a.js','src/barrel.ts','src/m.mts','src/query.ts','api/route.ts']);
  assert.deepEqual(result.findings,[{path:'src/a.js',name:'unused'}]);
});
test('preserves conservative computed constant candidates and reports unresolved computation',()=>{
  const result=scan({
    'src/a.ts':'export const value=1;',
    'tests/fixture.ts':"const target:string='../src/a.js'; const m=await import(target); const unresolved=await import(name);",
  },['src/a.ts']);
  assert.deepEqual(result.findings,[]);
  assert.deepEqual(result.dynamicReview.map(row=>row.constantCandidates),[['../src/a.js'],[]]);
});
test('fails on malformed parsed input instead of claiming no exports',()=>{
  assert.throws(()=>scan({'src/a.ts':'export const = ;'},['src/a.ts']),/Cannot inspect export graph/);
});

test('accounts only for the reviewed executable cross-context theme calls, not arbitrary strings or unrelated exports',()=>{
  const module='export function applyThemePreference(){}; export function themeTokens(){}; export const unused=1;';
  const actual="const proof=await c.eval(\`(async()=>{const mod=await import('/src/lib/theme.ts');mod.applyThemePreference('\${theme}');return {expectedCanvas:mod.themeTokens('\${theme}')}})()\`);";
  const candidates=['src/lib/theme.ts'];
  assert.deepEqual(scan({'src/lib/theme.ts':module,'scripts/content-entrance-qa.mjs':actual},candidates).findings,[{path:'src/lib/theme.ts',name:'unused'}]);
  for(const [name,source] of [
    ['scripts/content-entrance-qa.mjs','const sample='+JSON.stringify(actual)+';'],
    ['scripts/other-qa.mjs',actual],
    ['scripts/content-entrance-qa.mjs',actual.replace('c.eval','notBrowser.eval')],
    ['scripts/content-entrance-qa.mjs',actual.replace('expectedCanvas:mod.themeTokens','expectedCanvas:mod.unknown')],
  ]){
    assert.deepEqual(scan({'src/lib/theme.ts':module,[name]:source},candidates).findings.map(row=>row.name),['applyThemePreference','themeTokens','unused']);
  }
});
