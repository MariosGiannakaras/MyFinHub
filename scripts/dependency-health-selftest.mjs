import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseOutdatedReport, parseAuditReport, selectHealthNotification, notificationMarker } from './dependency-health-contract.mjs';

const result=(value,status=0)=>({status,stdout:JSON.stringify(value),signal:null});
const report=(severities=[])=>{
  const counts={info:0,low:0,moderate:0,high:0,critical:0,total:severities.length};
  const vulnerabilities=Object.fromEntries(severities.map((severity,i)=>{counts[severity]++;return ['pkg-'+i,{severity}];}));
  return {auditReportVersion:2,vulnerabilities,metadata:{vulnerabilities:counts}};
};
test('outdated accepts complete empty and populated reports but not missing or error results',()=>{
  assert.deepEqual(parseOutdatedReport(result({})),{});
  const update={example:{current:'1.0.0',wanted:'1.0.1',latest:'2.0.0'}};
  assert.deepEqual(parseOutdatedReport(result(update,1)),update);
  for(const candidate of [result({},1),result({error:{code:'EFAIL'}}),result({example:{latest:'2.0.0'}}),result([]),{status:0,stdout:''},{status:0,stdout:'{'},{status:null,stdout:'{}',signal:'SIGTERM'},{status:0,stdout:'{}',error:new Error('timeout')}])assert.throws(()=>parseOutdatedReport(candidate));
});
test('audit preserves actual low/moderate and high/critical counts with status agreement',()=>{
  assert.deepEqual(parseAuditReport(result(report())),report().metadata.vulnerabilities);
  assert.deepEqual(parseAuditReport(result(report(['moderate','low']))),report(['moderate','low']).metadata.vulnerabilities);
  assert.deepEqual(parseAuditReport(result(report(['high','critical']),1)),report(['high','critical']).metadata.vulnerabilities);
});
test('audit never treats empty, malformed, contradictory or incomplete evidence as clean',()=>{
  const mismatched=report(['high']);mismatched.metadata.vulnerabilities.high=0;
  const unknown=report(['low']);unknown.vulnerabilities['pkg-0'].severity='unknown';
  const stringCount=report();stringCount.metadata.vulnerabilities.total='0';
  for(const candidate of [result({}),result({error:{code:'EFAIL'}}),result(report(),1),result(report(['high']),0),result(mismatched,1),result(unknown),result(stringCount),{status:0,stdout:''},{status:0,stdout:'{'},{status:null,stdout:JSON.stringify(report()),signal:'SIGTERM'}])assert.throws(()=>parseAuditReport(candidate));
});
const title='Dependency/runtime health requires review';
const bot={login:'github-actions[bot]'};
const issue=(number,extra={})=>({number,title,user:bot,state:'open',body:notificationMarker+'\n# Report',...extra});
test('notification selects exact owned issue across pages; protects active #655 and excludes PRs',()=>{
  assert.equal(selectHealthNotification([[issue(655)]]),null);
  assert.equal(selectHealthNotification([[issue(655),issue(700,{pull_request:{}})]]),null);
  assert.deepEqual(selectHealthNotification([[issue(655)],[issue(701,{state:'closed'})]]),{number:701,state:'CLOSED'});
  assert.deepEqual(selectHealthNotification([[issue(702,{body:'# MyFinHub dependency/runtime health\n\nThis issue is maintained automatically by the read-only dependency health workflow. Dependency updates are never applied by this workflow.'})]]),{number:702,state:'OPEN'});
  assert.equal(selectHealthNotification([[issue(700,{title:'Unrelated owner issue'})]]),null);
});
test('notification refuses ambiguous, unowned or malformed matches',()=>{
  for(const pages of [[[issue(701),issue(702)]],[[issue(701,{user:{login:'human'}})]],[[issue(701,{body:'Owner-managed work'})]],[[issue(701,{state:'unknown'})]],[],[{}]])assert.throws(()=>selectHealthNotification(pages));
});
