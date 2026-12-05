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
  const native=(p_action:string,extra:Record<string,unknown>={},token=accessToken)=>rpc('myfinhub_android_local_lock',{p_action,...extra},token);
  const nativeMac=(challenge:any)=>createHmac('sha256',key).update([
    'myfinhub-android-native-lock/v1',challenge.mode,challenge.ownerId,challenge.sessionId,
    challenge.nonce,createHash('sha256').update(material).digest('hex'),
  ].join('\n')).digest('hex');
  const nativeTicket=(p_action:string,raw:string)=>native(p_action,{p_token_hash:createHash('sha256').update(raw).digest('hex')});
  let activePin:string|null=null;
  let nativeSession:string|null=null;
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
    // Independent Android trust: the same shared PIN remains configured but
    // a separate session-bound native proof (not a PIN or header claim) is required.
    assert([401,403].includes((await native('begin',{},aal1Token)).status),'AAL1 native enrollment accepted');
    const nativeStart=await native('begin');
    assert(nativeStart.body?.ok===true&&nativeStart.body?.mode==='enroll','Native enrollment challenge unavailable');
    const nativeChallenge=await native('read',{p_nonce:nativeStart.body.nonce});
    assert(nativeChallenge.body?.ownerId===userId&&nativeChallenge.body?.mode==='enroll','Native challenge identity mismatch');
    nativeSession=nativeChallenge.body.sessionId;
    assert(typeof nativeSession==='string'&&/^[0-9a-f-]{36}$/.test(nativeSession),'Invalid synthetic session ID');
    const nativeFields={p_nonce:nativeStart.body.nonce,p_material:material};
    assert((await native('complete',{...nativeFields,p_mac:mac(nativeChallenge.body)})).body?.ok===false,'Cross-protocol MAC accepted');
    assert((await native('complete',{...nativeFields,p_mac:'0'.repeat(64)})).body?.ok===false,'Forged native MAC accepted');
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===false,'Pending native challenge opened RLS');
    const nativeGrant=await native('complete',{...nativeFields,p_mac:nativeMac(nativeChallenge.body)});
    assert(nativeGrant.body?.ok===true&&typeof nativeGrant.body?.unlockToken==='string','Trusted native proof did not issue lease');
    const nativeToken=nativeGrant.body.unlockToken;
    assert((await nativeTicket('validate',nativeToken)).body?.ok===true,'Native ticket rejected');
    assert((await ticket('validate',nativeToken)).body===false,'Native ticket accepted by shared PIN path');
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===true,'Native proof did not open canonical RLS');
    assert((await native('complete',{...nativeFields,p_mac:nativeMac(nativeChallenge.body)})).body?.ok===false,'Native replay accepted');
    assert((await pin('change',{p_pin:activePin,p_new_pin:'6789'})).body?.ok===true,'Shared PIN change failed');
    activePin='6789';
    assert((await nativeTicket('validate',nativeToken)).body?.ok===true,'Web PIN change invalidated independent native lease');
    assert((await nativeTicket('touch',nativeToken)).body?.ok===true,'Native foreground touch failed');
    assert((await nativeTicket('revoke',nativeToken)).body?.ok===true,'Native revoke failed');
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===false,'Revoked native lease opened RLS');
    const nativeNext=await native('begin');
    const nativeRead=await native('read',{p_nonce:nativeNext.body.nonce});
    assert(nativeRead.body?.mode==='unlock'&&nativeRead.body?.material===material,'Native key was not retained');
    const nextGrant=await native('complete',{p_nonce:nativeNext.body.nonce,p_material:material,p_mac:nativeMac(nativeRead.body)});
    assert(nextGrant.body?.ok===true,'Native re-unlock failed');
    assert((await nativeTicket('revoke',nativeToken)).body?.ok===false,'Stale native token revoked new lease');
    assert((await nativeTicket('validate',nextGrant.body.unlockToken)).body?.ok===true,'Replacement native lease lost');
    admin("update private.myfinhub_android_local_sessions set expires_at=clock_timestamp()-interval '1 second' where session_id='"+nativeSession+"';");
    assert((await nativeTicket('validate',nextGrant.body.unlockToken)).body?.ok===false,'Expired native lease accepted');
    assert((await nativeTicket('touch',nextGrant.body.unlockToken)).body?.ok===false,'Expired native lease renewed');
    const remove=await pin('disable',{p_pin:activePin});
    assert(remove.body?.ok===true,'Synthetic PIN disable did not restore existing test harness');
    activePin=null;
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===false,'Native session fell through to disabled Web PIN');
    assert((await ticket('validate',nextGrant.body.unlockToken)).body===false,'Native session bypassed shared validation');
    // Restore the disposable test harness's original non-native session.
    admin("delete from private.myfinhub_android_local_sessions where session_id='"+nativeSession+"';");
    nativeSession=null;
    assert((await rpc('rheomiq_is_owner_aal2',{})).body===true,'Fixture cleanup did not restore original no-PIN access');
    console.log('[real-stack] PASS Android independent native RPC: AAL1, forged/domain-separated MAC, replay, independent Web PIN, RLS, touch/revoke/expiry');
    console.log('[real-stack] PASS Android biometric RPC: no secret, AAL1, PIN proof, forged MAC, replay, shared cooldown, RLS lease and PIN-generation revocation');
  }finally{
    if(activePin)await pin('disable',{p_pin:activePin}).catch(()=>{});
    if(nativeSession&&/^[0-9a-f-]{36}$/.test(nativeSession))admin("delete from private.myfinhub_android_local_sessions where session_id='"+nativeSession+"';");
    admin('delete from private.myfinhub_android_biometric_verifier;');
    key.fill(0);
  }
}
