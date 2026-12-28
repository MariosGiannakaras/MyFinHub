import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, existsSync, writeFileSync, promises as realPromises } from 'node:fs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';

const main=readFileSync(new URL('../desktop/main.cjs',import.meta.url),'utf8');
const block=(start,end)=>{
  const a=main.indexOf(start),b=main.indexOf(end,a+start.length);
  assert.ok(a>=0&&b>a);
  return main.slice(a,b);
};
const helpers=block('function assertUpdateResponse(', 'async function downloadUpdate()');
const installer=block('function powershellLiteral(', 'async function promptForAvailableUpdate()');
const bytes=Buffer.from('fixture-installer-bytes');
const hash=crypto.createHash('sha256').update(bytes).digest('hex');

function harness(t){
  const dir=mkdtempSync(path.join(tmpdir(),'myfinhub-update-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const filename=path.join(dir,'update.exe');
  const release={version:'9.0.0',installerSize:bytes.length};
  const calls=[];
  const context={
    fs,path,crypto,Buffer,TextDecoder,URL,AbortSignal,PRODUCT_NAME:'MyFinHub',
    app:{getVersion:()=> '1.0.0',quit:()=>{}},
    UPDATE_HOSTS:new Set(['github.com']),MIN_INSTALLER_BYTES:1,MAX_INSTALLER_BYTES:128,
    mainWindow:null,updateState:{status:'ready'},pendingRelease:release,downloadedInstaller:filename,
    downloadedInstallerReceipt:{release,filename,hash,size:bytes.length},process:{execPath:'original.exe'},
    setUpdateState(patch){Object.assign(context.updateState,patch);},
    sanitizedUpdateState(){return context.updateState;},
    spawn(...args){calls.push(args);return {unref(){}};},stopBackend(){},setTimeout(){},quitting:false,
  };
  const api=runInNewContext(helpers+'\n'+installer+'\n({assertUpdateResponse,readBoundedUpdateText,downloadText,downloadBinary,verifyInstallerFile,installDownloadedUpdate})',context);
  function response(chunks,{declared,url='https://github.com/download',ok=true}={}){
    let cancelled=false;
    const body=new ReadableStream({
      pull(controller){
        if(chunks.length)controller.enqueue(Buffer.from(chunks.shift()));
        else controller.close();
      },
      cancel(){cancelled=true;},
    });
    return {ok,url,body,headers:new Headers(declared===undefined?{}:{'content-length':String(declared)}),cancelled:()=>cancelled};
  }
  return {context,api,filename,calls,response};
}

test('metadata limit is enforced during streaming and rejected response is cancelled',async t=>{
  const {api,context,response}=harness(t);
  context.fetch=async()=>response(['ab','cd']);
  assert.equal(await api.downloadText('https://github.com/download',4),'abcd');
  let rejected=response(['abc','def','ghi','jkl']);
  context.fetch=async()=>rejected;
  await assert.rejects(api.downloadText('https://github.com/download',5),/Metadata too large/);
  assert.equal(rejected.cancelled(),true);
  rejected=response(['a','b','c'],{declared:100});
  context.fetch=async()=>rejected;
  await assert.rejects(api.downloadText('https://github.com/download',5),/Metadata too large/);
  assert.equal(rejected.cancelled(),true);
  rejected=response(['a','b','c'],{url:'https://example.invalid/update'});
  context.fetch=async()=>rejected;
  await assert.rejects(api.downloadText('https://github.com/download',5),/Untrusted/);
  assert.equal(rejected.cancelled(),true);
});

test('partial writes are completed and actual persisted installer bytes verified',async t=>{
  const {api,context,filename,response}=harness(t);
  context.fetch=async()=>response([bytes],{declared:bytes.length});
  let writes=0;
  context.fs={...fs,promises:{...realPromises,async open(...args){
    const handle=await realPromises.open(...args);
    return {close:()=>handle.close(),write(buffer,offset,length){writes++;return handle.write(buffer,offset,Math.min(length,3));}};
  }}};
  assert.equal(await api.downloadBinary('https://github.com/download',filename,hash,bytes.length),filename);
  assert.ok(writes>1);
  assert.deepEqual(readFileSync(filename),bytes);
  assert.equal(existsSync(filename+'.part'),false);
});

test('short, excessive, wrong-hash and zero-progress downloads leave no executable or partial',async t=>{
  const {api,context,filename,response}=harness(t);
  for(const payload of [bytes.subarray(0,3),Buffer.concat([bytes,bytes]),Buffer.alloc(bytes.length)]){
    context.fetch=async()=>response([payload]);
    await assert.rejects(api.downloadBinary('https://github.com/download',filename,hash,bytes.length));
    assert.equal(existsSync(filename),false);
    assert.equal(existsSync(filename+'.part'),false);
  }
  context.fetch=async()=>response([bytes]);
  context.fs={...fs,promises:{...realPromises,async open(...args){
    const handle=await realPromises.open(...args);
    return {close:()=>handle.close(),write:async()=>({bytesWritten:0})};
  }}};
  await assert.rejects(api.downloadBinary('https://github.com/download',filename,hash,bytes.length),/Incomplete installer write/);
  assert.equal(existsSync(filename+'.part'),false);
});

test('a replaced installer or stale receipt cannot spawn the helper',t=>{
  const {api,context,filename,calls}=harness(t);
  writeFileSync(filename,Buffer.alloc(bytes.length));
  assert.equal(api.installDownloadedUpdate().status,'error');
  assert.equal(calls.length,0);
  writeFileSync(filename,bytes);
  context.updateState.status='ready';
  context.downloadedInstaller=filename;
  context.downloadedInstallerReceipt={release:{...context.pendingRelease},filename,hash,size:bytes.length};
  assert.equal(api.installDownloadedUpdate().status,'error');
  assert.equal(calls.length,0);
});

test('verified installer launches only with a second hash check in the delayed helper',t=>{
  const {api,filename,calls}=harness(t);
  writeFileSync(filename,bytes);
  assert.equal(api.installDownloadedUpdate().status,'installing');
  assert.equal(calls.length,1);
  const command=calls[0][1].at(-1);
  assert.ok(command.indexOf('Get-FileHash -LiteralPath')>=0);
  assert.ok(command.indexOf('Get-FileHash -LiteralPath')<command.indexOf('$setup = Start-Process'));
  assert.ok(command.includes(hash));
  assert.ok(command.includes('exit 1'));
});
