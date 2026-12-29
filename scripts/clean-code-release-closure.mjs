import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { inventory } from './clean-code-inventory.mjs';
import { reviewUiTree, uiReviewIdentity } from './ui-ux-review-closure.mjs';

export const closurePath='quality/clean-code-release-closure.json';
export const criterionIds=Object.freeze([
  ...Array.from({length:150},(_,i)=>'CC'+String(i+1).padStart(3,'0')),
  ...Array.from({length:25},(_,i)=>'CS'+String(i+1).padStart(2,'0')),
]);
const acceptedVerdicts=new Set(['PASS','FIXED','N/A','INTENTIONAL']);
const closedFindings=new Set(['FIXED','INTENTIONAL','NON-MATERIAL']);
const severities=new Set(['critical','high','medium','low']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const evidence=value=>typeof value==='string'&&value.trim().length>0;
const requireCondition=(ok,message)=>{if(!ok)throw new Error(message);};

function scope(tracked){
  const receipt=tracked.entries.find(entry=>entry.path===closurePath);
  requireCondition(receipt?.type==='blob'&&receipt.mode==='100644','Missing regular release audit ledger.');
  return tracked.entries.filter(entry=>entry.path!==closurePath);
}

export function sourceIdentity(tracked){
  const entries=scope(tracked);
  // Exclude only the ledger itself to avoid a self-referential hash. Its
  // content is separately schema/coverage checked. Include all other tracked
  // bytes, modes, paths, documentation and assets, including this verifier.
  const sourceDigest=createHash('sha256').update(JSON.stringify(entries.map(
    ({path,mode,type,oid})=>[path,mode,type,oid],
  ))).digest('hex');
  return {sourceDigest,trackedFiles:entries.length,surfaces:[...new Set(entries.map(entry=>entry.surface))].sort()};
}

export function verifyReleaseClosure(tracked,ledger){
  const identity=sourceIdentity(tracked);
  requireCondition(record(ledger)&&ledger.schemaVersion===1&&Array.isArray(ledger.coverage)&&Array.isArray(ledger.criteria)&&Array.isArray(ledger.findings),'Malformed release audit ledger.');
  requireCondition(ledger.reviewedSourceDigest===identity.sourceDigest,'Release audit is incomplete or bound to a different source tree.');

  const entries=new Map(scope(tracked).map(entry=>[entry.path,entry.surface]));
  const covered=new Set();
  for(const group of ledger.coverage){
    requireCondition(record(group)&&['REVIEWED','EXCLUDED'].includes(group.disposition)&&identity.surfaces.includes(group.surface)&&Array.isArray(group.paths)&&group.paths.length>0&&evidence(group.evidence),'Invalid file coverage disposition or evidence.');
    for(const path of group.paths){
      requireCondition(entries.get(path)===group.surface&&!covered.has(path),'Unknown, misplaced or repeated file coverage.');
      covered.add(path);
    }
  }
  requireCondition(covered.size===entries.size,'Release audit file coverage is incomplete.');

  const findings=new Map();
  for(const finding of ledger.findings){
    requireCondition(record(finding)&&typeof finding.id==='string'&&/^F-[1-9]\d*$/.test(finding.id)&&!findings.has(finding.id)&&severities.has(finding.severity)&&closedFindings.has(finding.verdict)&&evidence(finding.evidence)&&evidence(finding.resolution),'Unclosed, duplicate or invalid audit finding.');
    requireCondition(!['critical','high'].includes(finding.severity)||finding.verdict==='FIXED','Material security or correctness finding remains unresolved.');
    findings.set(finding.id,finding.verdict);
  }
  const expected=new Set(criterionIds.flatMap(id=>identity.surfaces.map(surface=>id+':'+surface)));
  const seen=new Set(), referenced=new Set();
  for(const row of ledger.criteria){
    requireCondition(record(row)&&criterionIds.includes(row.id)&&identity.surfaces.includes(row.surface)&&acceptedVerdicts.has(row.verdict)&&evidence(row.evidence)&&Array.isArray(row.findingIds),'Missing or unaccepted criterion verdict/evidence.');
    const key=row.id+':'+row.surface;
    requireCondition(expected.has(key)&&!seen.has(key),'Duplicate or unknown criterion/surface verdict.');
    requireCondition(new Set(row.findingIds).size===row.findingIds.length&&row.findingIds.every(id=>findings.has(id)),'Missing or duplicate criterion finding reference.');
    requireCondition(row.verdict!=='FIXED'||row.findingIds.some(id=>findings.get(id)==='FIXED'),'Fixed criterion lacks verified finding evidence.');
    row.findingIds.forEach(id=>referenced.add(id));
    seen.add(key);
  }
  requireCondition(seen.size===expected.size,'Release audit criterion/surface coverage is incomplete.');
  requireCondition(referenced.size===findings.size,'Audit finding has no criterion reference.');
  return {...identity,criteria:criterionIds.length,criterionSurfaceVerdicts:seen.size,findings:findings.size};
}

const git=(cwd,args)=>execFileSync('git',['-C',cwd,...args],{maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
function main(args){
  requireCondition(args.length===0||(args.length===1&&args[0]==='--identity'),'Usage: node scripts/clean-code-release-closure.mjs [--identity]');
  const cwd=process.cwd();
  requireCondition(git(cwd,['rev-parse','--show-prefix']).toString('utf8').trim()==='','Release audit requires the repository root.');
  requireCondition(git(cwd,['status','--porcelain=v1','-z','--untracked-files=all','--ignore-submodules=none']).length===0,'Release audit requires a clean committed checkout.');
  const tracked=inventory(cwd);
  if(args.length){
    console.log(JSON.stringify({commit:tracked.commit,tree:tracked.tree,...sourceIdentity(tracked),uiReviewSourceDigest:uiReviewIdentity(tracked)},null,2));
    return;
  }
  sourceIdentity(tracked);
  const receipt=tracked.entries.find(entry=>entry.path===closurePath);
  const bytes=git(cwd,['cat-file','blob',receipt.oid]);
  requireCondition(bytes.length>0&&bytes.length<=4*1024*1024,'Invalid release audit ledger size.');
  const ledger=JSON.parse(new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes));
  const result=verifyReleaseClosure(tracked,ledger);
  const ui=reviewUiTree(cwd,tracked,{complete:true});
  console.log('UI review closure verified: '+ui.worklist.length+' explicit review requirements.');
  console.log('Release audit closure verified: '+tracked.commit+'; '+result.trackedFiles+' tracked files, '+result.criterionSurfaceVerdicts+' criterion/surface verdicts.');
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}
  catch(error){
    // Avoid logging ledger content, unknown file names or parser excerpts.
    console.error('Release audit closure failed.');
    if(error instanceof Error&&!(error instanceof SyntaxError)&&!('stderr' in error))console.error(error.message);
    process.exitCode=1;
  }
}
