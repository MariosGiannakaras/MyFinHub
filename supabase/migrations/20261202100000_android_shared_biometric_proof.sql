-- Android-originated extension of the existing shared PIN lease, not an
-- alternative owner/MFA/RLS policy. No runtime service-role key. The bridge
-- secret is provisioned out of band in the private table and matching server
-- environment; an empty table keeps biometrics unavailable.
create table private.myfinhub_android_biometric_verifier (
  singleton boolean primary key default true check (singleton),
  secret bytea not null check (octet_length(secret)=32)
);
alter table private.myfinhub_android_biometric_verifier enable row level security;
revoke all on private.myfinhub_android_biometric_verifier from public, anon, authenticated;

create table private.myfinhub_android_biometric_keys (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.myfinhub_device_sessions(session_id) on delete cascade,
  pin_generation bytea not null check (octet_length(pin_generation)=32),
  material text not null check (octet_length(material) between 1 and 8192),
  primary key(user_id, session_id)
);
alter table private.myfinhub_android_biometric_keys enable row level security;
revoke all on private.myfinhub_android_biometric_keys from public, anon, authenticated;

create table private.myfinhub_android_biometric_challenges (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.myfinhub_device_sessions(session_id) on delete cascade,
  pin_generation bytea not null check (octet_length(pin_generation)=32),
  mode text not null check (mode in ('enroll','unlock')),
  nonce text not null check (nonce ~ '^[A-Za-z0-9_-]{43}$'),
  expires_at timestamptz not null,
  primary key(user_id, session_id)
);
alter table private.myfinhub_android_biometric_challenges enable row level security;
revoke all on private.myfinhub_android_biometric_challenges from public, anon, authenticated;

-- Every action independently checks the SAME owner, AAL2, active-session
-- predicate as the PIN RPC. Caller-supplied identity/verified booleans are
-- deliberately not accepted. The HMAC binds trusted verification to a single
-- DB-created nonce, exact session, mode and exact credential material.
create or replace function public.myfinhub_android_biometric(
  p_action text, p_pin text default null, p_nonce text default null,
  p_material text default null, p_mac text default null
) returns jsonb
language plpgsql security definer set search_path=''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid := nullif((select auth.jwt())->>'session_id','')::uuid;
  v_lock public.myfinhub_app_lock%rowtype;
  v_key private.myfinhub_android_biometric_keys%rowtype;
  v_challenge private.myfinhub_android_biometric_challenges%rowtype;
  v_generation bytea;
  v_secret bytea;
  v_result jsonb;
  v_nonce text;
  v_ticket text;
  v_expected bytea;
  v_given bytea;
  v_difference integer := 0;
  v_i integer;
begin
  if v_uid is null or v_sid is null or not (
    select public.rheomiq_is_owner() and public.rheomiq_has_aal2()
    and private.myfinhub_session_is_active()
  ) then raise exception using errcode='42501',message='APP_LOCK_FORBIDDEN'; end if;
  if p_action is null or p_action not in ('status','begin-enroll','begin-unlock','read','complete') then
    raise exception using errcode='22023',message='APP_LOCK_INVALID_ACTION';
  end if;
  select secret into v_secret from private.myfinhub_android_biometric_verifier where singleton;
  if not found then return jsonb_build_object('ok',false,'available',false,'enrolled',false); end if;

  -- Same serialization boundary as PIN verification/change/disable/recovery.
  select * into v_lock from public.myfinhub_app_lock where user_id=v_uid for update;
  if not found then
    -- Preserve the canonical PIN rejection when setup changed concurrently.
    if p_action='begin-enroll' then
      return jsonb_build_object('ok',false,'error','APP_LOCK_NOT_CONFIGURED','enabled',false,'idleMinutes',5,'retryAfterMs',0);
    end if;
    return jsonb_build_object('ok',false,'available',false,'enrolled',false);
  end if;
  v_generation := extensions.digest(v_lock.pin_hash,'sha256');
  select * into v_key from private.myfinhub_android_biometric_keys
    where user_id=v_uid and session_id=v_sid and pin_generation=v_generation;
  if p_action='status' then
    return jsonb_build_object('ok',true,'available',true,'enrolled',v_key.material is not null);
  end if;

  -- PIN enrollment uses exactly the canonical verify RPC, including its typed
  -- cooldown response. The other biometric actions independently fail closed.
  if p_action<>'begin-enroll' and v_lock.blocked_until>clock_timestamp() then
    return jsonb_build_object('ok',false,'error','APP_LOCK_RATE_LIMITED');
  end if;
  if p_action='begin-enroll' then
    if p_pin is null or p_pin !~ '^[0-9]{4}$' then
      raise exception using errcode='22023',message='APP_LOCK_INVALID_PIN';
    end if;
    v_result := public.myfinhub_app_lock_action('verify',p_pin,null,null);
    if not coalesce((v_result->>'ok')::boolean,false) then return v_result; end if;
  elsif p_action='begin-unlock' then
    if v_key.material is null then return jsonb_build_object('ok',false,'error','BIOMETRIC_NOT_ENROLLED'); end if;
  end if;

  if p_action in ('begin-enroll','begin-unlock') then
    v_nonce := translate(trim(trailing '=' from encode(extensions.gen_random_bytes(32),'base64')),'+/','-_');
    insert into private.myfinhub_android_biometric_challenges(user_id,session_id,pin_generation,mode,nonce,expires_at)
      values(v_uid,v_sid,v_generation,case when p_action='begin-enroll' then 'enroll' else 'unlock' end,
        v_nonce,clock_timestamp()+interval '2 minutes')
      on conflict(user_id,session_id) do update set
        pin_generation=excluded.pin_generation, mode=excluded.mode, nonce=excluded.nonce, expires_at=excluded.expires_at;
    -- Enrollment authorizes one PIN unlock regardless of whether the optional
    -- biometric prompt is cancelled. Only PIN verification generated this ticket.
    return coalesce(v_result,jsonb_build_object('ok',true)) || jsonb_build_object('nonce',v_nonce);
  end if;

  if p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{43}$' then
    return jsonb_build_object('ok',false,'error','BIOMETRIC_CHALLENGE_REQUIRED');
  end if;
  select * into v_challenge from private.myfinhub_android_biometric_challenges
    where user_id=v_uid and session_id=v_sid and nonce=p_nonce
      and pin_generation=v_generation and expires_at>clock_timestamp() for update;
  if not found then return jsonb_build_object('ok',false,'error','BIOMETRIC_CHALLENGE_REQUIRED'); end if;
  if p_action='read' then
    return jsonb_build_object('ok',true,'ownerId',v_uid,'sessionId',v_sid,
      'mode',v_challenge.mode,'nonce',v_challenge.nonce,'material',
      case when v_challenge.mode='unlock' then v_key.material else null end);
  end if;

  if p_material is null or octet_length(p_material) not between 1 and 8192
    or p_mac is null or p_mac !~ '^[0-9a-f]{64}$' then
    return jsonb_build_object('ok',false,'error','BIOMETRIC_PROOF_REJECTED');
  end if;
  if v_challenge.mode='unlock' and (v_key.material is null or p_material<>v_key.material) then
    return jsonb_build_object('ok',false,'error','BIOMETRIC_PROOF_REJECTED');
  end if;
  v_expected := extensions.hmac(convert_to(
    'myfinhub-android-biometric/v1' || chr(10) || v_challenge.mode || chr(10) ||
    v_uid::text || chr(10) || v_sid::text || chr(10) || p_nonce || chr(10) ||
    encode(extensions.digest(convert_to(p_material,'UTF8'),'sha256'),'hex'),'UTF8'),v_secret,'sha256');
  v_given := decode(p_mac,'hex');
  for v_i in 0..31 loop
    v_difference := v_difference | (get_byte(v_expected,v_i) # get_byte(v_given,v_i));
  end loop;
  if v_difference<>0 then return jsonb_build_object('ok',false,'error','BIOMETRIC_PROOF_REJECTED'); end if;
  if not (select private.myfinhub_session_is_active()) then
    raise exception using errcode='42501',message='APP_LOCK_FORBIDDEN';
  end if;
  -- Challenge consumption and credential/ticket publication are atomic.
  delete from private.myfinhub_android_biometric_challenges
    where user_id=v_uid and session_id=v_sid and nonce=p_nonce;
  if v_challenge.mode='enroll' then
    insert into private.myfinhub_android_biometric_keys(user_id,session_id,pin_generation,material)
      values(v_uid,v_sid,v_generation,p_material)
      on conflict(user_id,session_id) do update set pin_generation=excluded.pin_generation,material=excluded.material;
    return jsonb_build_object('ok',true,'enrolled',true);
  end if;
  v_ticket := translate(trim(trailing '=' from encode(extensions.gen_random_bytes(32),'base64')),'+/','-_');
  insert into public.myfinhub_app_lock_tickets(token_hash,user_id,session_id,expires_at)
    values(encode(extensions.digest(v_ticket,'sha256'),'hex'),v_uid,v_sid,
      clock_timestamp()+make_interval(mins=>v_lock.idle_minutes));
  return jsonb_build_object('ok',true,'enabled',true,'idleMinutes',v_lock.idle_minutes,
    'retryAfterMs',0,'unlockToken',v_ticket);
end
$$;
revoke all on function public.myfinhub_android_biometric(text,text,text,text,text) from public, anon;
grant execute on function public.myfinhub_android_biometric(text,text,text,text,text) to authenticated;
