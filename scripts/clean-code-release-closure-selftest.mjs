import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { inventory } from './clean-code-inventory.mjs';
import { closurePath, criterionIds, sourceIdentity, verifyReleaseClosure } from './clean-code-release-closure.mjs';
import { uiLedgerPath,runtimeManifestPath,uiReviewIdentity,uiReviewWorklist } from './ui-ux-review-closure.mjs';

const script=fileURLToPath(new URL('./clean-code-release-closure.mjs',import.meta.url));
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'myfinhub-release-audit-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',['-C',root,...args],{stdio:['ignore','pipe','pipe']});
  git('init','-q');git('config','user.name','Audit fixture');git('config','user.email','fixture@example.invalid');git('config','commit.gpgsign','false');
  function write(path,data){mkdirSync(dirname(join(root,path)),{recursive:true});writeFileSync(join(root,path),data);}
  function commit(){git('add','--all');git('commit','-qm','fixture');}
  write('src/lib/money.ts','export const fixture=1;\n');
  write('docs/contract.md','synthetic contract\n');
  const manifest={schema:'myfinhub-649-rendered-state-coverage-v1',routeIds:['fixture'],settingsTabIds:['fixture'],routeMatrix:{requiredViewports:[{id:'mobile',width:320,height:740}],themes:['light'],baselineRunner:'scripts/fixture.mjs'},namedSurfaces:[{id:'fixture',runner:'scripts/fixture.mjs'}],requiredStates:[{id:'fixture',runner:'scripts/fixture.mjs'}]};
  write(runtimeManifestPath,JSON.stringify(manifest));write(closurePath,'{}');write(uiLedgerPath,'{}');commit();
  const before=inventory(root);
  write(uiLedgerPath,JSON.stringify({schemaVersion:1,reviewedSourceDigest:uiReviewIdentity(before),reviews:[{ids:uiReviewWorklist(before,manifest).map(item=>item.id),verdict:'REVIEWED',evidence:'Synthetic UI fixture only.',rationale:'Synthetic verifier fixture only.',findingIds:[]}],findings:[]}));commit();
  const tracked=inventory(root), identity=sourceIdentity(tracked);
  const complete={schemaVersion:1,reviewedSourceDigest:identity.sourceDigest,
    coverage:identity.surfaces.map(surface=>({surface,disposition:'REVIEWED',
      paths:tracked.entries.filter(e=>e.path!==closurePath&&e.surface===surface).map(e=>e.path),
      evidence:'Synthetic fixture only.'})),
    criteria:criterionIds.flatMap(id=>identity.surfaces.map(surface=>({id,surface,verdict:'PASS',evidence:'Synthetic fixture only.',findingIds:[]}))),
    findings:[]};
  const save=ledger=>{write(closurePath,JSON.stringify(ledger));commit();};
  const run=args=>spawnSync(process.execPath,[script,...args],{cwd:root,encoding:'utf8'});
  return {root,git,write,commit,tracked,identity,complete,save,run};
}

test('complete synthetic ledger verifies and survives a ledger-only commit without a self-referential hash',t=>{
  const {root,identity,complete,save,run}=fixture(t);
  save(complete);
  const result=verifyReleaseClosure(inventory(root),complete);
  assert.equal(result.criteria,175);
  assert.equal(result.criterionSurfaceVerdicts,175*identity.surfaces.length);
  assert.equal(result.sourceDigest,identity.sourceDigest);
  assert.equal(run([]).status,0);
  assert.deepEqual(JSON.parse(run(['--identity']).stdout).sourceDigest,identity.sourceDigest);
});

test('rejects missing, duplicate and unaccepted criterion or surface verdicts',t=>{
  const {tracked,complete}=fixture(t);
  for(const mutate of [
    ledger=>ledger.criteria.pop(),
    ledger=>ledger.criteria.push(ledger.criteria[0]),
    ledger=>ledger.criteria[0].verdict='OPEN',
    ledger=>ledger.criteria[0].surface='unknown',
    ledger=>ledger.criteria[0].id='CC151',
    ledger=>ledger.criteria[0].evidence=' ',
    ledger=>ledger.criteria[0].verdict='FIXED',
  ]){
    const ledger=structuredClone(complete);mutate(ledger);
    assert.throws(()=>verifyReleaseClosure(tracked,ledger));
  }
});

test('rejects incomplete or duplicate file coverage and unjustified exclusions',t=>{
  const {tracked,complete}=fixture(t);
  for(const mutate of [
    ledger=>ledger.coverage.pop(),
    ledger=>ledger.coverage[0].paths.push(ledger.coverage[0].paths[0]),
    ledger=>ledger.coverage[0].paths.push('nonexistent.txt'),
    ledger=>{ledger.coverage[0].disposition='EXCLUDED';ledger.coverage[0].evidence='';},
  ]){
    const ledger=structuredClone(complete);mutate(ledger);
    assert.throws(()=>verifyReleaseClosure(tracked,ledger));
  }
});

test('requires closed material findings with criterion references and regression evidence',t=>{
  const {tracked,complete}=fixture(t);
  complete.findings=[{id:'F-1',severity:'high',verdict:'FIXED',evidence:'Synthetic finding.',resolution:'Synthetic regression.'}];
  complete.criteria[0].verdict='FIXED';complete.criteria[0].findingIds=['F-1'];
  assert.equal(verifyReleaseClosure(tracked,complete).findings,1);
  for(const mutate of [
    ledger=>ledger.findings[0].verdict='BLOCKED',
    ledger=>ledger.findings[0].verdict='NON-MATERIAL',
    ledger=>ledger.findings[0].resolution='',
    ledger=>ledger.criteria[0].findingIds=['F-2'],
    ledger=>{ledger.criteria[0].verdict='PASS';ledger.criteria[0].findingIds=[];},
  ]){
    const ledger=structuredClone(complete);mutate(ledger);
    assert.throws(()=>verifyReleaseClosure(tracked,ledger));
  }
});

test('rejects incomplete ledger, dirty checkout and changed committed source including docs',t=>{
  const {write,commit,complete,save,run}=fixture(t);
  save({schemaVersion:1,reviewedSourceDigest:null,coverage:[],criteria:[],findings:[]});
  assert.equal(run([]).status,1);
  save(complete);
  write('docs/contract.md','changed contract\n');
  assert.match(run([]).stderr,/clean committed checkout/);
  commit();
  assert.match(run([]).stderr,/different source tree/);
  write('untracked.txt','synthetic\n');
  assert.equal(run([]).status,1);
});

test('a complete Clean Code ledger cannot bypass an incomplete independent UI review',t=>{
  const {root,write,commit,complete,save,run}=fixture(t);
  write(uiLedgerPath,JSON.stringify({schemaVersion:1,reviewedSourceDigest:null,reviews:[],findings:[]}));commit();
  const tracked=inventory(root);
  complete.reviewedSourceDigest=sourceIdentity(tracked).sourceDigest;
  save(complete);
  assert.equal(verifyReleaseClosure(inventory(root),complete).criteria,175);
  const rejected=run([]);
  assert.equal(rejected.status,1);
  assert.match(rejected.stderr,/UI review is incomplete or bound to a different source tree/);
});
