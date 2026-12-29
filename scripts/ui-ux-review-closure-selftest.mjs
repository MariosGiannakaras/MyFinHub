import {test} from 'node:test';
import assert from 'node:assert/strict';
import {uiLedgerPath,uiReviewFileKind,uiReviewIdentity,uiReviewWorklist,evaluateUiReview,wcagIds} from './ui-ux-review-closure.mjs';

const oid='a'.repeat(40);
const file=path=>({path,type:'blob',mode:'100644',oid});
const tracked={commit:oid,tree:oid,entries:['src/App.tsx','src/styles.css','desktop/setup.html','src/hooks/a.mts','docs/example.md','quality/clean-code-release-closure.json',uiLedgerPath].map(file)};
const manifest={schema:'myfinhub-649-rendered-state-coverage-v1',routeIds:['dashboard','settings'],settingsTabIds:['general'],routeMatrix:{requiredViewports:[{id:'mobile',width:320,height:740}],themes:['light','dark'],baselineRunner:'scripts/fixture.mjs'},namedSurfaces:[{id:'login',runner:'scripts/fixture.mjs'}],requiredStates:[{id:'pending',runner:'scripts/fixture.mjs'}]};
const complete=()=>({schemaVersion:1,reviewedSourceDigest:uiReviewIdentity(tracked),reviews:[{ids:uiReviewWorklist(tracked,manifest).map(row=>row.id),verdict:'REVIEWED',evidence:'Synthetic fixture only.',rationale:'Synthetic verifier test.',findingIds:[]}],findings:[]});

test('same canonical runtime matrix and owned source inventory, 55 distinct WCAG A/AA criteria',()=>{
  const list=uiReviewWorklist(tracked,manifest);
  assert.equal(wcagIds.length,55);assert.equal(new Set(wcagIds).size,55);
  assert.equal(list.filter(row=>row.kind==='file').length,4);
  assert.equal(list.filter(row=>row.kind==='route').length,4);
  assert.equal(uiReviewFileKind(file('docs/example.md')),null);
  assert.equal(uiReviewFileKind({...file('src/link.ts'),mode:'120000'}),'special-review-required');
  assert.equal(uiReviewFileKind(file('src/hooks/a.mts')),'source');
  assert.ok(list.some(row=>row.id==='wcag:3.3.8'));
  assert.ok(!list.some(row=>row.id==='wcag:4.1.1'));
  assert.equal(evaluateUiReview(tracked,manifest,complete(),{complete:true}).pending,0);
});
test('empty or stale ledger reports every obligation pending, never auto-accepts',()=>{
  const empty={schemaVersion:1,reviewedSourceDigest:null,reviews:[],findings:[]};
  const report=evaluateUiReview(tracked,manifest,empty);
  assert.equal(report.pending,report.worklist.length);
  assert.throws(()=>evaluateUiReview(tracked,manifest,empty,{complete:true}),/incomplete or bound/);
  const old=complete(),changed=structuredClone(tracked);changed.entries[0].oid='b'.repeat(40);
  const stale=evaluateUiReview(changed,manifest,old);
  assert.equal(stale.pending,stale.worklist.length);assert.equal(stale.staleReviews,old.reviews[0].ids.length);
  assert.throws(()=>evaluateUiReview(changed,manifest,old,{complete:true}),/different source tree/);
  const receiptOnly=structuredClone(tracked);receiptOnly.entries.find(row=>row.path===uiLedgerPath).oid='c'.repeat(40);
  assert.equal(uiReviewIdentity(receiptOnly),uiReviewIdentity(tracked));
});
test('rejects missing, duplicate, excluded route, invalid evidence and open material findings',()=>{
  for(const mutate of [
    ledger=>ledger.reviews[0].ids.pop(),
    ledger=>ledger.reviews[0].ids.push(ledger.reviews[0].ids[0]),
    ledger=>ledger.reviews[0].ids.push('unknown'),
    ledger=>ledger.reviews[0].verdict='PENDING',
    ledger=>ledger.reviews[0].verdict='N/A',
    ledger=>ledger.reviews[0].verdict='SHARED',
    ledger=>ledger.reviews[0].evidence=' ',
    ledger=>ledger.reviews[0].verdict='FIXED',
    ledger=>ledger.findings.push({id:'fixture',severity:'high',verdict:'OPEN',evidence:'Synthetic fixture'}),
  ]){
    const ledger=complete();mutate(ledger);
    assert.throws(()=>evaluateUiReview(tracked,manifest,ledger,{complete:true}));
  }
});
test('rejects malformed or duplicate route requirements',()=>{
  const changed=structuredClone(manifest);changed.routeIds.push('dashboard');
  assert.throws(()=>uiReviewWorklist(tracked,changed),/Duplicate UI review requirement/);
  const missing=structuredClone(manifest);missing.requiredStates=[];
  assert.throws(()=>uiReviewWorklist(tracked,missing),/Missing canonical named/);
});

test('stale shared-source review survives a removed source path only as pending historical evidence',()=>{
  const ledger=complete();
  ledger.reviews[0].ids=ledger.reviews[0].ids.filter(id=>id!=='file:src/App.tsx');
  ledger.reviews.push({ids:['file:src/App.tsx'],verdict:'SHARED',evidence:'Synthetic fixture.',rationale:'Synthetic shared evidence.',findingIds:[]});
  const changed=structuredClone(tracked);changed.entries=changed.entries.filter(row=>row.path!=='src/App.tsx');
  const stale=evaluateUiReview(changed,manifest,ledger);
  assert.equal(stale.pending,stale.worklist.length);
  assert.ok(stale.staleReviews>0);
  assert.throws(()=>evaluateUiReview(changed,manifest,ledger,{complete:true}),/different source tree/);
});
