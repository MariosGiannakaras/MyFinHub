import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { inventory } from './clean-code-inventory.mjs';

// Reuse the canonical #649 runtime matrix and the existing static UI scanner.
// This is a review worklist and an evidence-completeness check, not an
// automated accessibility verdict or a second browser runner.
export const uiLedgerPath='quality/ui-ux-review-ledger.json';
export const runtimeManifestPath='docs/audits/WHOLE_APP_RENDERED_STATE_COVERAGE_649.json';
const sourceLedgerPath='quality/clean-code-release-closure.json';
const sourceExt=new Set(['.ts','.tsx','.mts','.cts','.js','.jsx','.cjs','.mjs']);
const htmlEntrypoints=new Set(['index.html','qa.html','payment-flow-qa.html','public/404.html']);
const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const requireCondition=(ok,message)=>{if(!ok)throw new Error(message)};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const evidence=value=>typeof value==='string'&&value.trim().length>0;

// Normative WCAG 2.2 levels A/AA, W3C Recommendation 2024-12-12.
// https://www.w3.org/TR/2024/REC-WCAG22-20241212/
// 4.1.1 is obsolete and removed; AAA criteria are not mandatory AA.
export const wcagIds=Object.freeze([
  '1.1.1',
  '1.2.1','1.2.2','1.2.3','1.2.4','1.2.5',
  '1.3.1','1.3.2','1.3.3','1.3.4','1.3.5',
  '1.4.1','1.4.2','1.4.3','1.4.4','1.4.5','1.4.10','1.4.11','1.4.12','1.4.13',
  '2.1.1','2.1.2','2.1.4','2.2.1','2.2.2','2.3.1',
  '2.4.1','2.4.2','2.4.3','2.4.4','2.4.5','2.4.6','2.4.7','2.4.11',
  '2.5.1','2.5.2','2.5.3','2.5.4','2.5.7','2.5.8',
  '3.1.1','3.1.2','3.2.1','3.2.2','3.2.3','3.2.4','3.2.6',
  '3.3.1','3.3.2','3.3.3','3.3.4','3.3.7','3.3.8','4.1.2','4.1.3',
]);
const heuristics=Object.freeze(['visibility','real-world','control','consistency','prevention','recognition','efficiency','minimalism','recovery','help']);
// These obligations are the existing M7 plan's task/state/design clusters,
// not assertions that any of them has already been exercised.
const tasks=Object.freeze([
  'shell-navigation-shortcuts-focus','controls-interaction-states','auth-pin-session-recovery','not-found-route-recovery',
  'transaction-create-edit-reverse-filter','split-transfer-reconcile','savings-goals',
  'loan-credit-lending-recurring','card-vault-archive','reports-drillthrough',
  'planning-budgets','settings-taxonomy-backup-history','interrupted-conflicting-save',
  'native-startup-update-recovery',
]);
const profiles=Object.freeze([
  'wide-desktop-windowed','short-landscape-resize','text-zoom-200','reflow-320',
  'text-spacing','forced-colors','touch-pointer-cancellation','virtual-keyboard-safe-area',
  'dense-sparse-long-greek-money','motion-interruption-reversal','chart-nonvisual-equivalent',
]);
const design=Object.freeze([
  'hierarchy-type-readability','spacing-grid-density','color-contrast-theme',
  'icon-brand-language','shared-primitives-states','purposeful-motion',
  'data-meaning-privacy','validation-recovery-feedback',
]);

export function uiReviewFileKind(entry){
  const path=entry.path,ext=extname(path).toLowerCase();
  const owned=path.startsWith('src/')||path.startsWith('desktop/')||htmlEntrypoints.has(path);
  if(!owned)return null;
  if(entry.type!=='blob'||entry.mode==='120000')return 'special-review-required';
  if(ext==='.html')return 'html-review-required';
  if(ext==='.css')return 'styles';
  if(sourceExt.has(ext))return 'source';
  return null;
}

function readJsonBlob(cwd,tracked,path){
  const entry=tracked.entries.find(item=>item.path===path);
  requireCondition(entry?.type==='blob'&&entry.mode==='100644','Missing regular UI review input.');
  const bytes=execFileSync('git',['-C',cwd,'cat-file','blob',entry.oid],{
    maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe'],
  });
  return JSON.parse(decoder.decode(bytes));
}

export function uiReviewIdentity(tracked){
  // The UI review is written first, then the whole-source closure includes
  // its bytes. Excluding both receipts here avoids a circular digest.
  for(const path of [uiLedgerPath,sourceLedgerPath])
    requireCondition(tracked.entries.some(entry=>entry.path===path&&entry.type==='blob'&&entry.mode==='100644'),'Missing regular audit ledger.');
  const entries=tracked.entries.filter(entry=>![uiLedgerPath,sourceLedgerPath].includes(entry.path));
  return createHash('sha256').update(JSON.stringify(entries.map(
    ({path,mode,type,oid})=>[path,mode,type,oid],
  ))).digest('hex');
}

export function uiReviewWorklist(tracked,manifest){
  requireCondition(record(manifest)&&manifest.schema==='myfinhub-649-rendered-state-coverage-v1','Invalid canonical runtime manifest.');
  const items=[];
  const add=(id,kind,details={})=>items.push({id,kind,...details});
  for(const entry of tracked.entries){
    const kind=uiReviewFileKind(entry);
    if(kind)add('file:'+entry.path,'file',{path:entry.path,oid:entry.oid,sourceKind:kind});
  }
  requireCondition(items.length>0,'Missing owned UI source inventory.');
  const routes=manifest.routeIds,tabs=manifest.settingsTabIds,views=manifest.routeMatrix?.requiredViewports,themes=manifest.routeMatrix?.themes;
  requireCondition(Array.isArray(routes)&&routes.length>0&&Array.isArray(tabs)&&tabs.length>0&&Array.isArray(views)&&views.length>0&&Array.isArray(themes)&&themes.length>0,'Incomplete canonical route matrix.');
  for(const route of routes)for(const view of views)for(const theme of themes){
    requireCondition(evidence(route)&&evidence(view.id)&&Number.isInteger(view.width)&&view.width>0&&Number.isInteger(view.height)&&view.height>0&&['light','dark'].includes(theme),'Invalid runtime matrix cell.');
    add('route:'+route+':'+view.id+':'+theme,'route',{route,viewport:view,theme,runner:manifest.routeMatrix.baselineRunner});
  }
  for(const tab of tabs)add('settings:'+tab,'task');
  for(const [kind,rows] of [['surface',manifest.namedSurfaces],['state',manifest.requiredStates]]){
    requireCondition(Array.isArray(rows)&&rows.length>0,'Missing canonical named runtime requirements.');
    for(const row of rows){requireCondition(record(row)&&evidence(row.id)&&evidence(row.runner),'Invalid runtime owner.');add(kind+':'+row.id,kind,{runner:row.runner});}
  }
  for(const id of tasks)add('task:'+id,'task');
  for(const id of profiles)add('profile:'+id,'profile');
  for(const id of wcagIds)add('wcag:'+id,'criterion');
  for(const id of heuristics)add('heuristic:'+id,'criterion');
  for(const id of design)add('design:'+id,'criterion');
  requireCondition(new Set(items.map(item=>item.id)).size===items.length,'Duplicate UI review requirement.');
  return items;
}

export function evaluateUiReview(tracked,manifest,ledger,{complete=false}={}){
  const sourceDigest=uiReviewIdentity(tracked),items=uiReviewWorklist(tracked,manifest);
  requireCondition(record(ledger)&&ledger.schemaVersion===1&&Array.isArray(ledger.reviews)&&Array.isArray(ledger.findings),'Malformed UI review ledger.');
  requireCondition(ledger.reviewedSourceDigest===null||(typeof ledger.reviewedSourceDigest==='string'&&/^[a-f0-9]{64}$/.test(ledger.reviewedSourceDigest)),'Invalid UI review source identity.');
  const current=ledger.reviewedSourceDigest===sourceDigest;
  if(complete)requireCondition(current,'UI review is incomplete or bound to a different source tree.');
  const expected=new Map(items.map(item=>[item.id,item])),seen=new Map(),findings=new Map(),referenced=new Set();
  for(const finding of ledger.findings){
    requireCondition(record(finding)&&evidence(finding.id)&&!findings.has(finding.id)&&['critical','high','medium','low'].includes(finding.severity)&&['FIXED','INTENTIONAL','NON-MATERIAL','OPEN','BLOCKED'].includes(finding.verdict)&&evidence(finding.evidence),'Invalid UI review finding.');
    if(complete){
      requireCondition(['FIXED','INTENTIONAL','NON-MATERIAL'].includes(finding.verdict)&&evidence(finding.resolution),'Unclosed UI review finding.');
      requireCondition(!['critical','high'].includes(finding.severity)||finding.verdict==='FIXED','Material UI finding remains unresolved.');
    }
    findings.set(finding.id,finding.verdict);
  }
  for(const review of ledger.reviews){
    requireCondition(record(review)&&Array.isArray(review.ids)&&review.ids.length>0&&['REVIEWED','FIXED','SHARED','N/A','PENDING','BLOCKED'].includes(review.verdict)&&evidence(review.evidence)&&evidence(review.rationale)&&Array.isArray(review.findingIds),'Invalid UI review disposition.');
    if(complete)requireCondition(!['PENDING','BLOCKED'].includes(review.verdict),'UI review contains pending or blocked evidence.');
    requireCondition(new Set(review.findingIds).size===review.findingIds.length&&review.findingIds.every(id=>findings.has(id)),'Missing or duplicate UI finding reference.');
    if(review.verdict==='FIXED')requireCondition(review.findingIds.some(id=>findings.get(id)==='FIXED'),'Fixed UI review lacks regression finding.');
    review.findingIds.forEach(id=>referenced.add(id));
    for(const id of review.ids){
      const item=expected.get(id);
      // A stale ledger is never accepted. Old IDs may no longer be present;
      // keep them visible as stale instead of silently disposing of them.
      requireCondition(evidence(id)&&!seen.has(id),'Invalid or duplicate UI review disposition.');
      if(current||complete)requireCondition(item,'Unknown UI review requirement.');
      if(item?.kind==='route')requireCondition(['REVIEWED','FIXED','PENDING','BLOCKED'].includes(review.verdict),'Required route cell needs direct review evidence.');
      if(item&&item.kind!=='file'&&review.verdict==='SHARED')requireCondition(item.kind==='criterion','Shared source review cannot substitute for a runtime task.');
      if(item&&review.verdict==='N/A')requireCondition(item.kind==='criterion'||item.kind==='file','Required runtime obligation cannot be excluded.');
      seen.set(id,review.verdict);
    }
  }
  if(complete){
    requireCondition(seen.size===expected.size&&items.every(item=>seen.has(item.id)),'UI review coverage is incomplete.');
    requireCondition(referenced.size===findings.size,'UI finding has no review reference.');
  }
  const worklist=items.map(item=>({...item,status:current?(seen.get(item.id)??'PENDING'):'PENDING'}));
  const counts={};
  for(const item of worklist)counts[item.kind]=(counts[item.kind]??0)+1;
  return {schemaVersion:1,commit:tracked.commit,tree:tracked.tree,sourceDigest,ledgerCurrent:current,counts,
    pending:worklist.filter(item=>['PENDING','BLOCKED'].includes(item.status)).length,
    staleReviews:current?0:seen.size,findings:findings.size,worklist,
    limitation:'Structural evidence completeness only. Static candidates and CI scores do not prove semantic review or WCAG conformance.'};
}

export function reviewUiTree(cwd,tracked,{complete=false}={}){
  return evaluateUiReview(tracked,readJsonBlob(cwd,tracked,runtimeManifestPath),readJsonBlob(cwd,tracked,uiLedgerPath),{complete});
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    requireCondition(args.length===0||(args.length===2&&args[0]==='--ref'&&evidence(args[1])),'Usage: node scripts/ui-ux-review-closure.mjs [--ref <commit>]');
    const cwd=process.cwd();
    process.stdout.write(JSON.stringify(reviewUiTree(cwd,inventory(cwd,args[1]??'HEAD')),null,2)+'\n');
  }catch{console.error('UI review worklist failed to verify inputs or ledger.');process.exitCode=1}
}
