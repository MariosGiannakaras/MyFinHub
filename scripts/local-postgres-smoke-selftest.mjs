import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The drivers are Ubuntu-runner shell scripts. All executable tests here
// use a synthetic sudo executable; no PostgreSQL or service is contacted.
const linux=process.platform==='linux';
const root=fileURLToPath(new URL('../',import.meta.url));
const drivers=['app-lock','finance-event-cents','repayment-chronology']
  .map(name=>'scripts/'+name+'-local-postgres-smoke.sh');
function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'myfinhub-local-db-smoke-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const marker=join(dir,'sudo-called');
  writeFileSync(join(dir,'sudo'),'#!/bin/bash\nprintf "%s\\n" "$@" > "$SMOKE_MARKER"\nexit 0\n',{mode:0o700});
  const env={PATH:dir+':/usr/bin:/bin',SMOKE_MARKER:marker};
  return {env,marker};
}
test('all smoke drivers reject connection settings before invoking any service or SQL',{skip:!linux},t=>{
  const {env,marker}=fixture(t);
  for(const driver of drivers){
    for(const name of ['SUPABASE_URL','DATABASE_URL','PGHOST','PGHOSTADDR','PGPORT','PGUSER','PGDATABASE','PGPASSWORD','PGOPTIONS','PGSERVICE','PGSERVICEFILE','PGSYSCONFDIR','PGPASSFILE']){
      const result=spawnSync('/bin/bash',[driver],{cwd:root,env:{...env,[name]:'synthetic-external-setting'},encoding:'utf8',timeout:5000});
      assert.equal(result.status,1,driver+' '+name);
      assert.match(result.stderr,/Refusing configured PostgreSQL\/Supabase/);
      assert.ok(!result.stderr.includes('synthetic-external-setting'));
      assert.equal(existsSync(marker),false);
    }
  }
});
test('shared helper uses only clean local Unix socket commands and rejects other tools',{skip:!linux},t=>{
  const {env,marker}=fixture(t);
  const call=spawnSync('/bin/bash',['-c',
    'source scripts/local-postgres-smoke-common.sh; assert_local_postgres_smoke_environment && local_postgres_smoke psql --no-psqlrc -X -v ON_ERROR_STOP=1 -d fixture'],
    {cwd:root,env,encoding:'utf8',timeout:5000});
  assert.equal(call.status,0,call.stderr);
  const args=spawnSync('/bin/cat',[marker],{encoding:'utf8'}).stdout.trim().split('\n');
  assert.deepEqual(args,['-u','postgres','--','env','-i','PATH=/usr/bin:/bin','psql',
    '--host=/var/run/postgresql','--port=5432','--username=postgres','--no-psqlrc','-X','-v','ON_ERROR_STOP=1','-d','fixture']);
  rmSync(marker);
  const rejected=spawnSync('/bin/bash',['-c','source scripts/local-postgres-smoke-common.sh; local_postgres_smoke invalid'],{cwd:root,env,encoding:'utf8'});
  assert.equal(rejected.status,1);
  assert.equal(existsSync(marker),false);
});
test('all shared shell entrypoints parse as Bash',{skip:!linux},()=>{
  for(const file of [...drivers,'scripts/local-postgres-smoke-common.sh']){
    const result=spawnSync('/bin/bash',['-n',file],{cwd:root,encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);
  }
});
