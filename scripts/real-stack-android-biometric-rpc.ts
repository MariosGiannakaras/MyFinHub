import { createHash, createHmac, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';

// This is intentionally local-only QA. The ephemeral bridge secret never
// enters the runtime production environment or a committed fixture.
export async function runAndroidBiometricRpcProof(options:{
  apiUrl:string;publishable:string;accessToken:string;aal1Token:string;userId:string;
}){
  const {apiUrl,publishable,accessToken,aal1Token,userId}=options;
  if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(apiUrl))throw new Error('Biometric RPC proof requires isolated local Supabase');
  const assert=(condition:unknown,message:string)=>{if(!condition)throw new Error(message);};
  const key=randomBytes(32);
  const admin=(sql:string)=>execFileSync('docker',['exec','-i','supabase_db_rheomiq','psql','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1'],{
    input:sql,stdio:['pipe','ignore','pipe'],
  });
  const rpc=async(name:string,params:Record<string,unknown>,token=accessToken)=>{
    const response=await fetch(apiUrl+'/rest/v1/rpc/'+name,{method:'POST',
      headers:{apikey:publishable,authorization:'Bearer '+token,'content-type':'application/json'},
      body:JSON.stringify(params)});
    return {status:response.status,body:await response.json().catch(()=>null)};
  };
  const bio=(p_action:string,extra:Record<string,unknown>={},token=accessToken)=>rpc('myfinhub_android_biometric',{p_action,...extra},token);
  const pin=(p_action:string,extra:Record<string,unknown>={})=>rpc('myfinhub_app_lock_action',{p_action,...extra});
  const ticket=(p_action:string,raw:string)=>rpc('myfinhub_app_lock_ticket',{
    p_action,p_token_hash:createHash('sha256').update(raw).digest('hex'),
  });
  const material=JSON.stringify({synthetic:'trusted-verifier-output-for-DB-boundary-only'});
  const mac=(challenge:any)=>createHmac('sha256',key).update([
    'myfinhub-android-biometric/v1',challenge.mode,challenge.ownerId,challenge.sessionId,
    challenge.nonce,createHash('sha256').update(material).digest('hex'),
  ].join('\n')).digest('hex');
  let activePin:string|null=null;
  try{
    const disabled=await bio('status');
    assert(disabled.status===200&&disabled.body?.available===false,'Unprovisioned biometric capability must fail closed');
    admin("insert into private.myfinhub_android_biometric_verifier(singleton,secret) values(true,decode('"+key.toString('hex')+"','hex'));");
    const noPin=await bio('begin-enroll',{p_pin:'1234'});
    assert(noPin.body?.ok===false&&noPin.body?.error==='APP_LOCK_NOT_CONFIGURED'&&noPin.body?.enabled===false&&
      noPin.body?.idleMinutes===5&&noPin.body?.retryAfterMs===0&&noPin.body?.nonce===undefined&&
      noPin.body?.unlockToken===undefined,'Enrollment after concurrent PIN disable lost canonical setup status');
    const configured=await pin('configure',{p_new_pin:'1234'});
    assert(configured.status===200&&configured.body?.ok===true,'Synthetic shared PIN configure failed');
    activePin='1234';
    const unauthorized=await bio('status',{},aal1Token);
    assert([401,403].includes(unauthorized.status),'AAL1 direct biometric RPC was accepted');
    const before=await bio('begin-unlock');
    assert(before.body?.ok===false,'Unenrolled biometric challenge was issued');
    const wrong=await bio('begin-enroll',{p_pin:'9999'});
    assert(wrong.body?.ok===false&&wrong.body?.error==='APP_LOCK_WRONG_PIN','Enrollment did not enforce PIN verification');
    const enrollment=await bio('begin-enroll',{p_pin:activePin});
    assert(enrollment.body?.ok===true&&typeof enrollment.body?.unlockToken==='string'&&typeof enrollment.body?.nonce==='string','Authorized enrollment challenge missing');
    const enroll=await bio('read',{p_nonce:enrollment.body.nonce});
    assert(enroll.body?.ownerId===userId&&enroll.body?.mode==='enroll','Enrollment challenge identity mismatch');
    const forged=await bio('complete',{p_nonce:enrollment.body.nonce,p_material:material,p_mac:'0'.repeat(64)});
    assert(forged.body?.ok===false,'Direct RPC accepted forged enrollment proof');
    const completed=await bio('complete',{p_nonce:enrollment.body.nonce,p_material:material,p_mac:mac(enroll.body)});
    assert(completed.body?.enrolled===true&&completed.body?.unlockToken===undefined,'Enrollment improperly issued an additional ticket');
    assert((await bio('complete',{p_nonce:enrollment.body.nonce,p_material:material,p_mac:mac(enroll.body)})).body?.ok===false,'Enrollment challenge replay succeeded');
    assert((await ticket('revoke',enrollment.body.unlockToken)).body===true,'PIN ticket revoke failed');
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===false,'Locked direct RLS predicate allowed access');
    // The global PIN failure budget must also apply to enrollment. A canonical
    // typed denial is required so Android can display the exact retry deadline.
    for(let i=0;i<5;i++){
      const attempt=await pin('verify',{p_pin:'9999'});
      assert(attempt.body?.error==='APP_LOCK_WRONG_PIN','Synthetic lockout setup failed');
    }
    const blocked=await bio('begin-enroll',{p_pin:activePin});
    assert(blocked.body?.ok===false&&blocked.body?.error==='APP_LOCK_RATE_LIMITED'&&blocked.body?.enabled===true&&
      blocked.body?.idleMinutes===5&&typeof blocked.body?.retryAfterMs==='number'&&blocked.body.retryAfterMs>0&&
      blocked.body?.nonce===undefined&&blocked.body?.unlockToken===undefined,'Enrollment lost the canonical lockout response');
    const blockedUnlock=await bio('begin-unlock');
    assert(blockedUnlock.body?.ok===false&&blockedUnlock.body?.error==='APP_LOCK_RATE_LIMITED'&&
      blockedUnlock.body?.nonce===undefined&&(await rpc('rheomiq_is_owner_aal2',{})).body===false,
      'Biometric unlock bypassed the global PIN lockout');
    // Advance only the disposable local fixture's cooldown, without sleeping or
    // altering the production 30-second limit.
    admin("update public.myfinhub_app_lock set blocked_until=clock_timestamp()-interval '1 second' where blocked_until>clock_timestamp();");
    const start=await bio('begin-unlock');
    const unlock=await bio('read',{p_nonce:start.body.nonce});
    assert(unlock.body?.mode==='unlock'&&unlock.body?.material===material,'Unlock challenge material mismatch');
    const fake=await bio('complete',{p_nonce:start.body.nonce,p_material:material,p_mac:'0'.repeat(64)});
    assert(fake.body?.ok===false&&(await rpc('rheomiq_is_owner_aal2',{})).body===false,'Forged unlock opened RLS');
    const verified=await bio('complete',{p_nonce:start.body.nonce,p_material:material,p_mac:mac(unlock.body)});
    assert(verified.body?.ok===true&&typeof verified.body?.unlockToken==='string','Trusted proof did not issue shared ticket');
    assert((await ticket('validate',verified.body.unlockToken)).body===true,'Biometric ticket is not accepted by existing lease gate');
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===true,'Biometric lease did not open existing RLS predicate');
    assert((await bio('complete',{p_nonce:start.body.nonce,p_material:material,p_mac:mac(unlock.body)})).body?.ok===false,'Unlock challenge replay succeeded');
    const stale=await bio('begin-unlock');
    const staleProof=await bio('read',{p_nonce:stale.body.nonce});
    const changed=await pin('change',{p_pin:activePin,p_new_pin:'5678'});
    assert(changed.body?.ok===true,'Synthetic PIN change failed');
    activePin='5678';
    assert((await bio('status')).body?.enrolled===false,'PIN change failed to revoke biometric enrollment');
    assert((await bio('complete',{p_nonce:stale.body.nonce,p_material:material,p_mac:mac(staleProof.body)})).body?.ok===false,'Old PIN generation proof survived change');
    assert((await ticket('validate',verified.body.unlockToken)).body===false,'PIN change left old biometric lease valid');
    const remove=await pin('disable',{p_pin:activePin});
    assert(remove.body?.ok===true,'Synthetic PIN disable did not restore existing test harness');
    activePin=null;
    console.log('[real-stack] PASS Android biometric RPC: no secret, AAL1, PIN proof, forged MAC, replay, shared cooldown, RLS lease and PIN-generation revocation');
  }finally{
    if(activePin)await pin('disable',{p_pin:activePin}).catch(()=>{});
    admin('delete from private.myfinhub_android_biometric_verifier;');
    key.fill(0);
  }
}
