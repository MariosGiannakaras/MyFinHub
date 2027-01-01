import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));

// Use the same isolated CDP strategy as the existing Reports suite. A fresh
// profile and port for every launch prevent stale state poisoning a retry.
export async function startRemediationBrowser(label,{binary,hideScrollbars=false}={}){
  if(typeof hideScrollbars!=='boolean')throw new Error('Invalid capture scrollbar policy');
  const configured=process.env.MYFINHUB_QA_USE_FALLBACK==='1'?process.env.MYFINHUB_QA_FALLBACK_BROWSER:process.env.MYFINHUB_QA_PRIMARY_BROWSER;
  const chrome=binary||configured||execFileSync('bash',['-lc','command -v chromium || command -v chromium-browser || command -v google-chrome'],{encoding:'utf8'}).trim();
  if(!chrome)throw new Error('Chrome/Chromium is required for '+label+' remediation QA.');
  const port=await new Promise((resolve,reject)=>{
    const listener=createServer();
    listener.once('error',reject);
    listener.listen(0,'127.0.0.1',()=>{
      const address=listener.address();
      listener.close(error=>{
        if(error)reject(error);
        else if(!address||typeof address==='string')reject(new Error('Could not reserve a Chromium CDP port for '+label));
        else resolve(address.port);
      });
    });
  });
  const profile=mkdtempSync(join(tmpdir(),'myfinhub-'+label+'-remediation-qa-chrome-'));
  const child=spawn(chrome,['--headless=new',`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1',`--user-data-dir=${profile}`,'--no-sandbox','--disable-gpu','--disable-dev-shm-usage','--no-first-run','--no-default-browser-check',...(hideScrollbars?['--hide-scrollbars']:[]),'about:blank'],{stdio:['ignore','ignore','pipe'],env:{...process.env,DBUS_SESSION_BUS_ADDRESS:''}});
  let diagnostics='',spawnError='';
  child.stderr?.on('data',chunk=>{diagnostics=(diagnostics+chunk.toString()).slice(-4000)});
  child.on('error',error=>{spawnError=error.message});
  child.once('close',()=>{
    try{rmSync(profile,{recursive:true,force:true,maxRetries:5,retryDelay:100})}
    catch(error){console.warn('Chromium profile cleanup failed: '+error.message)}
  });
  async function waitHttp(url){
    for(let i=0;i<120;i++){
      if(spawnError||child.exitCode!==null||child.signalCode!==null)throw new Error(`Browser bootstrap exited before CDP was ready for ${label} (exit ${child.exitCode}, signal ${child.signalCode}, spawn ${spawnError||'ok'}): ${diagnostics}`);
      try{const response=await fetch(url);if(response.ok)return}catch{}
      await sleep(150);
    }
    throw new Error(`Timed out waiting for ${url} with ${chrome}: ${diagnostics||'no browser diagnostics'}`);
  }
  return {child,port,waitHttp};
}
