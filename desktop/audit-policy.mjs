import { spawnSync } from 'node:child_process';

const auditArgs=['audit','--audit-level=high','--json'];
const npmCli=process.env.npm_execpath;
const command=npmCli?process.execPath:(process.platform==='win32'?(process.env.ComSpec||'cmd.exe'):'npm');
const args=npmCli?[npmCli,...auditArgs]:(process.platform==='win32'?['/d','/s','/c','npm audit --audit-level=high --json']:auditArgs);
const result=spawnSync(command,args,{encoding:'utf8',shell:false});
const raw=(result.stdout||'').trim();
const invalid=message=>{
  process.stderr.write(result.stderr||'');
  process.stderr.write(`Desktop dependency audit could not be verified: ${message}\n`);
  process.exit(1);
};
if(result.error||result.signal||!raw)invalid('npm audit did not return a complete JSON report.');

let report;
try{report=JSON.parse(raw)}catch{invalid('invalid JSON report.');}
const vulnerabilities=report?.vulnerabilities;
const counts=report?.metadata?.vulnerabilities;
const blockedSeverities=new Set(['high','critical']);
const knownSeverities=new Set(['info','low','moderate','high','critical']);
if(!vulnerabilities||typeof vulnerabilities!=='object'||Array.isArray(vulnerabilities)||!counts||
  !['high','critical'].every(key=>Number.isSafeInteger(counts[key])&&counts[key]>=0)||
  !Object.values(vulnerabilities).every(entry=>knownSeverities.has(String(entry?.severity||'').toLowerCase()))){
  invalid('missing or malformed vulnerability results.');
}
const blocking=Object.entries(vulnerabilities)
  .filter(([,entry])=>blockedSeverities.has(String(entry.severity).toLowerCase()));
if(blocking.length||counts.high>0||counts.critical>0||result.status!==0){
  process.stdout.write(raw+'\n');
  process.stderr.write(`Desktop dependency audit blocked: ${blocking.map(([name])=>name).join(', ')||'nonzero audit result or high/critical count'}.\n`);
  process.exit(1);
}
// A passing high/critical gate is not proof of zero findings. Keep the
// existing npm report available to reviewers for compatible remediation.
if(Object.keys(vulnerabilities).length>0){
  process.stdout.write('Desktop dependency audit nonblocking findings (npm JSON):\n'+raw+'\n');
}
process.stdout.write('Desktop dependency audit passed with no high/critical findings.\n');
