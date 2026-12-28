import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const severities=['info','low','moderate','high','critical'];
const requireCondition=(ok,message)=>{if(!ok)throw new Error(message);};
const title='Dependency/runtime health requires review';
export const notificationMarker='<!-- myfinhub:dependency-health-notification -->';
const legacyFooter='This issue is maintained automatically by the read-only dependency health workflow. Dependency updates are never applied by this workflow.';

function completeNpmReport(result){
  requireCondition(!result.error&&!result.signal&&[0,1].includes(result.status)&&typeof result.stdout==='string'&&result.stdout.trim(),'npm command did not return a complete JSON report.');
  let value;
  try{value=JSON.parse(result.stdout);}catch{throw new Error('npm command returned invalid JSON.');}
  requireCondition(record(value)&&!Object.hasOwn(value,'error'),'npm command returned an error or invalid report shape.');
  return value;
}

export function parseOutdatedReport(result){
  const value=completeNpmReport(result);
  requireCondition(Object.values(value).every(entry=>record(entry)&&['current','wanted','latest'].every(key=>typeof entry[key]==='string'&&entry[key].trim())),'Missing or malformed outdated package information.');
  requireCondition(result.status===0||Object.keys(value).length>0,'Nonzero npm outdated result without package evidence.');
  return value;
}

export function parseAuditReport(result){
  const value=completeNpmReport(result);
  const counts=value.metadata?.vulnerabilities;
  const vulnerabilities=value.vulnerabilities;
  requireCondition(record(counts)&&record(vulnerabilities)&&[...severities,'total'].every(key=>Number.isSafeInteger(counts[key])&&counts[key]>=0),'Missing or malformed vulnerability results.');
  const actual=Object.fromEntries(severities.map(severity=>[severity,0]));
  for(const entry of Object.values(vulnerabilities)){
    requireCondition(record(entry)&&severities.includes(entry.severity),'Unknown vulnerability severity.');
    actual[entry.severity]++;
  }
  requireCondition(severities.every(key=>actual[key]===counts[key])&&counts.total===Object.keys(vulnerabilities).length,'Vulnerability totals do not match report evidence.');
  requireCondition(result.status===0?(counts.high+counts.critical===0):(counts.high+counts.critical>0),'npm audit exit status does not match vulnerability results.');
  return Object.fromEntries([...severities,'total'].map(key=>[key,counts[key]]));
}

export function selectHealthNotification(pages){
  requireCondition(Array.isArray(pages)&&pages.length>0&&pages.every(Array.isArray),'Invalid paginated issue response.');
  const matches=[];
  for(const issue of pages.flat()){
    requireCondition(record(issue)&&Number.isSafeInteger(issue.number)&&issue.number>0&&typeof issue.title==='string','Invalid issue identity.');
    // #655 is the owner-directed audit tracker, not a notification. Its
    // historical bot report/body and author must never grant automation access.
    if(issue.number===655||Object.hasOwn(issue,'pull_request')||issue.title!==title)continue;
    const body=issue.body??'';
    const owned=issue.user?.login==='github-actions[bot]'&&typeof body==='string'&&(
      body.startsWith(notificationMarker+'\n')||
      (body.startsWith('# MyFinHub dependency/runtime health\n')&&body.includes(legacyFooter))
    );
    requireCondition(owned&&['open','closed'].includes(issue.state),'Matching health issue is not an owned notification.');
    matches.push({number:issue.number,state:issue.state.toUpperCase()});
  }
  requireCondition(matches.length<=1,'Multiple health notifications require deliberate reconciliation.');
  return matches[0]??null;
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    requireCondition(process.argv.length===4&&process.argv[2]==='--notification-target','Invalid notification selection arguments.');
    const target=selectHealthNotification(JSON.parse(readFileSync(process.argv[3],'utf8')));
    if(target)process.stdout.write(target.number+'\t'+target.state+'\n');
  }catch{console.error('Dependency health notification ownership could not be verified. No issue mutation authorized.');process.exitCode=1;}
}
