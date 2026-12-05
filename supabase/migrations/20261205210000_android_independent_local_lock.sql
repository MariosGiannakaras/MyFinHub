-- Android-only independent local privacy lock. Native app identity is verified
-- by the server against hardware attestation and the approved APK signer.
-- A UA, client platform, bearer alone or an ambient AAL2 JWT cannot enroll.
-- Reuse the private, separately provisioned bridge key; domain-separate the MAC.
create table private.myfinhub_android_local_sessions (
  user_id uuid not null references auth.users(id) on delete cascade,
  session_id uuid not null references public.myfinhub_device_sessions(session_id) on delete cascade,
  material text check (octet_length(material) between 1 and 8192),
  nonce text check (nonce ~ '^[A-Za-z0-9_-]{43}$'),
  challenge_expires_at timestamptz,
  token_hash text check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz,
  primary key(user_id, session_id),
  check ((nonce is null)=(challenge_expires_at is null)),
  check ((token_hash is null)=(expires_at is null))
);
alter table private.myfinhub_android_local_sessions enable row level security;
revoke all on private.myfinhub_android_local_sessions from public, anon, authenticated;

-- For an attested native session, only its own live native lease satisfies
-- finance RLS; otherwise keep the existing Web/Windows/older-client rule.
-- Pending challenges without verified material cannot change that rule.
create or replace function private.myfinhub_app_lock_session_unlocked()
returns boolean language sql stable security definer set search_path=''
as $$
  select case when exists(
    select 1 from private.myfinhub_android_local_sessions n
      where n.user_id=(select auth.uid())
        and n.session_id::text=coalesce((select auth.jwt())->>'session_id','')
        and n.material is not null
  ) then exists(
    select 1 from private.myfinhub_android_local_sessions n
      where n.user_id=(select auth.uid())
        and n.session_id::text=coalesce((select auth.jwt())->>'session_id','')
        and n.material is not null and n.token_hash is not null and n.expires_at>now()
  ) else not exists(
    select 1 from public.myfinhub_app_lock l where l.user_id=(select auth.uid())
  ) or exists(
    select 1 from public.myfinhub_app_lock_tickets t
      where t.user_id=(select auth.uid())
        and t.session_id::text=coalesce((select auth.jwt())->>'session_id','')
        and t.expires_at>now()
  ) end;
$$;

-- Native sessions must not fall through to the shared API ticket (including
-- when the Web PIN is disabled). Preserve all shared ticket operations for
-- the other sessions exactly; native grants live in a separate table.
create or replace function public.myfinhub_app_lock_ticket(p_action text,p_token_hash text)
returns boolean
language plpgsql security definer set search_path=''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_session uuid;
begin
  if v_uid is null or not (select public.rheomiq_is_owner() and public.rheomiq_has_aal2() and private.myfinhub_session_is_active()) then
    raise exception using errcode='42501',message='APP_LOCK_FORBIDDEN';
  end if;
  v_session := nullif((select auth.jwt())->>'session_id','')::uuid;
  if v_session is null then return false; end if;
  if p_action='validate' and exists(
    select 1 from private.myfinhub_android_local_sessions n
      where n.user_id=v_uid and n.session_id=v_session and n.material is not null
  ) then return false; end if;
  if p_action='validate' and not exists(select 1 from public.myfinhub_app_lock where user_id=v_uid) then return true; end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then return false; end if;

  if p_action='validate' then
    return exists(select 1 from public.myfinhub_app_lock_tickets
      where user_id=v_uid and session_id=v_session and token_hash=p_token_hash and expires_at>clock_timestamp());
  end if;
  if p_action='touch' then
    update public.myfinhub_app_lock_tickets ticket
      set expires_at=clock_timestamp()+make_interval(mins=>pin_state.idle_minutes)
      from public.myfinhub_app_lock pin_state
      where ticket.user_id=v_uid and ticket.session_id=v_session
        and ticket.token_hash=p_token_hash and ticket.expires_at>clock_timestamp()
        and pin_state.user_id=v_uid;
    return found;
  end if;
  if p_action='revoke' then
    if not exists(select 1 from public.myfinhub_app_lock_tickets
      where user_id=v_uid and session_id=v_session and token_hash=p_token_hash) then return false; end if;
    delete from public.myfinhub_app_lock_tickets where user_id=v_uid and session_id=v_session;
    return true;
  end if;
  return false;
end
$$;
revoke all on function public.myfinhub_app_lock_ticket(text,text) from public, anon;
grant execute on function public.myfinhub_app_lock_ticket(text,text) to authenticated;


-- No caller-supplied identity or approval boolean. All actions require the
-- existing owner+AAL2+active-device checks; only the trusted server can mint
-- a grant by matching a DB-created nonce and a domain-separated MAC.
create or replace function public.myfinhub_android_local_lock(
  p_action text, p_nonce text default null, p_material text default null,
  p_mac text default null, p_token_hash text default null
) returns jsonb language plpgsql security definer set search_path=''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_sid uuid := nullif((select auth.jwt())->>'session_id','')::uuid;
  v_row private.myfinhub_android_local_sessions%rowtype;
  v_secret bytea;
  v_nonce text;
  v_mode text;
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
  if p_action is null or p_action not in ('begin','read','complete','validate','touch','revoke') then
    raise exception using errcode='22023',message='APP_LOCK_INVALID_ACTION';
  end if;

  -- Validate without modifying the lease; actual foreground activity alone
  -- extends it. Validate never accepts a missing or expired token.
  if p_action='validate' then
    return jsonb_build_object('ok',coalesce(
      p_token_hash ~ '^[0-9a-f]{64}$' and exists(
        select 1 from private.myfinhub_android_local_sessions
          where user_id=v_uid and session_id=v_sid and material is not null
            and token_hash=p_token_hash and expires_at>clock_timestamp()
      ),false));
  end if;

  -- Serialize state changes against the exact active device and its revocation.
  perform 1 from public.myfinhub_device_sessions
    where session_id=v_sid and user_id=v_uid and revoked_at is null for update;
  if not found or not (select private.myfinhub_session_is_active()) then
    raise exception using errcode='42501',message='APP_LOCK_FORBIDDEN';
  end if;
  select * into v_row from private.myfinhub_android_local_sessions
    where user_id=v_uid and session_id=v_sid for update;

  if p_action in ('touch','revoke') then
    if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' or
      v_row.token_hash is null or v_row.token_hash<>p_token_hash then
      return jsonb_build_object('ok',false);
    end if;
    if p_action='touch' then
      if v_row.expires_at<=clock_timestamp() then return jsonb_build_object('ok',false); end if;
      update private.myfinhub_android_local_sessions
        set expires_at=clock_timestamp()+interval '5 minutes'
        where user_id=v_uid and session_id=v_sid;
    else
      -- A stale token cannot revoke a replacement lease.
      update private.myfinhub_android_local_sessions
        set token_hash=null,expires_at=null,nonce=null,challenge_expires_at=null
        where user_id=v_uid and session_id=v_sid;
    end if;
    return jsonb_build_object('ok',true);
  end if;

  select secret into v_secret from private.myfinhub_android_biometric_verifier where singleton;
  if not found then return jsonb_build_object('ok',false,'error','NATIVE_LOCK_UNAVAILABLE'); end if;
  v_mode := case when v_row.material is null then 'enroll' else 'unlock' end;

  if p_action='begin' then
    v_nonce := translate(trim(trailing '=' from encode(extensions.gen_random_bytes(32),'base64')),'+/','-_');
    insert into private.myfinhub_android_local_sessions(user_id,session_id,nonce,challenge_expires_at)
      values(v_uid,v_sid,v_nonce,clock_timestamp()+interval '2 minutes')
      on conflict(user_id,session_id) do update set
        nonce=excluded.nonce,challenge_expires_at=excluded.challenge_expires_at,
        token_hash=null,expires_at=null;
    return jsonb_build_object('ok',true,'mode',v_mode,'nonce',v_nonce);
  end if;

  if p_nonce is null or p_nonce !~ '^[A-Za-z0-9_-]{43}$'
    or v_row.nonce is null or v_row.nonce<>p_nonce
    or v_row.challenge_expires_at<=clock_timestamp() then
    return jsonb_build_object('ok',false,'error','NATIVE_LOCK_CHALLENGE_REQUIRED');
  end if;
  if p_action='read' then
    return jsonb_build_object('ok',true,'ownerId',v_uid,'sessionId',v_sid,
      'mode',v_mode,'nonce',v_row.nonce,'material',v_row.material);
  end if;

  if p_material is null or octet_length(p_material) not between 1 and 8192
    or p_mac is null or p_mac !~ '^[0-9a-f]{64}$'
    or (v_mode='unlock' and p_material<>v_row.material) then
    return jsonb_build_object('ok',false,'error','NATIVE_LOCK_PROOF_REJECTED');
  end if;
  v_expected := extensions.hmac(convert_to(
    'myfinhub-android-native-lock/v1' || chr(10) || v_mode || chr(10) ||
    v_uid::text || chr(10) || v_sid::text || chr(10) || p_nonce || chr(10) ||
    encode(extensions.digest(convert_to(p_material,'UTF8'),'sha256'),'hex'),'UTF8'),v_secret,'sha256');
  v_given := decode(p_mac,'hex');
  for v_i in 0..31 loop
    v_difference := v_difference | (get_byte(v_expected,v_i) # get_byte(v_given,v_i));
  end loop;
  if v_difference<>0 then return jsonb_build_object('ok',false,'error','NATIVE_LOCK_PROOF_REJECTED'); end if;
  if not (select private.myfinhub_session_is_active()) then
    raise exception using errcode='42501',message='APP_LOCK_FORBIDDEN';
  end if;

  v_ticket := translate(trim(trailing '=' from encode(extensions.gen_random_bytes(32),'base64')),'+/','-_');
  update private.myfinhub_android_local_sessions set material=p_material,
    nonce=null,challenge_expires_at=null,
    token_hash=encode(extensions.digest(v_ticket,'sha256'),'hex'),
    expires_at=clock_timestamp()+interval '5 minutes'
    where user_id=v_uid and session_id=v_sid;
  -- Remove only legacy tickets on this exact newly-native session.
  delete from public.myfinhub_app_lock_tickets where user_id=v_uid and session_id=v_sid;
  return jsonb_build_object('ok',true,'idleMinutes',5,'unlockToken',v_ticket);
end
$$;
revoke all on function public.myfinhub_android_local_lock(text,text,text,text,text) from public, anon;
grant execute on function public.myfinhub_android_local_lock(text,text,text,text,text) to authenticated;
