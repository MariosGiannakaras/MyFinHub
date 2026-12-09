import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Hosted ledger 74/74 verified after ordered v1.7.6 production rollout on 2026-12-09 (#702). Recheck before any future schema change.
const productionApplied=[
  "20260817063947_create_rheomiq_state.sql",
  "20260817070649_enable_pg_net.sql",
  "20260817084023_secure_single_owner_access.sql",
  "20260817085117_enforce_owner_rls_invoker.sql",
  "20260817091858_require_aal2_finance_access.sql",
  "20260817094500_enforce_expected_revision.sql",
  "20260817094600_remove_import_artifacts.sql",
  "20260817165000_enforce_backup_integrity.sql",
  "20260817191500_add_mutable_state_save.sql",
  "20260818173209_add_card_secret_vault.sql",
  "20260818173321_optimize_card_secret_rls.sql",
  "20260819072000_tighten_card_secret_grants.sql",
  "20260824205000_add_account_metadata.sql",
  "20260825192943_add_durable_history.sql",
  "20260825194121_harden_durable_history.sql",
  "20260825194135_bound_durable_history_pruning.sql",
  "20260825194146_allow_history_audit_actions.sql",
  "20260825194447_tighten_history_metadata_grants.sql",
  "20260825194800_optimize_durable_history_rls.sql",
  "20260825195120_tighten_account_metadata_function_grants.sql",
  "20260901133549_fix_account_metadata_upsert_conflict.sql",
  "20260903141314_add_private_android_releases.sql",
  "20260904083000_add_device_session_registry.sql",
  "20260904144018_add_android_release_channels.sql",
  "20260904193923_add_financial_provider_registry.sql",
  "20260905004603_add_financial_provider_assets.sql",
  "20260905010544_add_financial_provider_assets_bucket.sql",
  "20260905011145_fix_history_parent_fk_delete.sql",
  "20260905020000_refresh_financial_provider_brand_assets.sql",
  "20260930062504_harden_active_device_sensitive_rls.sql",
  "20260930062619_move_active_device_rls_helper_private.sql",
  "20260930075049_align_financial_provider_brand_assets.sql",
  "20260930095835_backfill_verified_piraeus_wordmark.sql",
  "20260930100713_backfill_canonical_payzy_viva_assets.sql",
  "20260930103651_provider_asset_storage_metadata.sql",
  "20260930104343_rename_payzy_provider_to_magenta_pay.sql",
  "20260930104535_add_database_health_check.sql",
  "20260930104721_remove_empty_legacy_provider_assets.sql",
  "20260930105145_make_state_writes_history_atomic.sql",
  "20260930105508_index_provider_asset_foreign_keys.sql",
  "20260930114105_add_database_health_check.sql",
  "20260930114624_merge_database_health_contract.sql",
  "20260930115252_fix_database_health_history_state_check.sql",
  "20260930122054_relational_finance_ledger_cutover.sql",
  "20260930122418_index_relational_finance_foreign_keys.sql",
  "20260930195848_enable_user_managed_provider_assets.sql",
  "20261001192135_manage_financial_provider_assets.sql",
  "20261001220945_reject_cross_account_id_collisions.sql",
  "20261008165700_add_recurring_service_assets.sql",
  "20261009190000_allow_recurring_service_asset_storage_owner_read.sql",
  "20261010013500_atomic_card_vault_cleanup.sql",
  "20261010145500_guard_pending_card_secret_cleanup_intent.sql",
  "20261019110000_protect_irreversible_history_boundaries.sql",
  "20261021091500_add_lending_writeoff_event_kind.sql",
  "20261021211500_allow_noncash_writeoff_health.sql",
  "20261022213500_expand_budget_scope_to_subcategories.sql",
  "20261024150000_add_device_details_and_nicknames.sql",
  "20261024160000_shared_owner_app_lock.sql",
  "20261105204000_guard_stale_import_revision.sql",
  "20261112220000_guard_mutable_receivable_chronology.sql",
  "20261119081500_guard_changed_event_cent_precision.sql",
  "20261120000500_guard_recurring_service_asset_path_provenance.sql",
  "20261120001000_guard_provider_asset_path_provenance.sql",
  "20261122080000_restrict_provider_catalog_to_owner_aal2.sql",
  "20261122211000_guard_provider_binding_cross_provider.sql",
  "20261122214000_guard_recurring_asset_direct_lifecycle.sql",
  "20261122225000_guard_bound_provider_artwork_active.sql",
  "20261125090000_add_artwork_upload_intents.sql",
  "20261202100000_android_shared_biometric_proof.sql",
  "20261205210000_android_independent_local_lock.sql",
  "20261207094500_guard_shared_purchase_groups.sql",
  "20261207100000_guard_confirmed_legacy_allocations.sql",
  "20261207110000_guard_noncard_loan_payments.sql",
  "20261208200000_guard_grouped_personal_allocations.sql",
] as const;

const releasePending=[] as const;

describe('production migration ledger source contract',()=>{
  it('tracks production-applied and explicitly release-pending migration filenames',()=>{
    const local=readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')).sort();
    expect(local).toEqual([...productionApplied,...releasePending].sort());
    expect(new Set([...productionApplied,...releasePending]).size).toBe(local.length);
    expect(releasePending).toEqual([]);
    expect(productionApplied).toHaveLength(74);
    expect(productionApplied).toContain('20261207094500_guard_shared_purchase_groups.sql');
    expect(productionApplied).toContain('20261207100000_guard_confirmed_legacy_allocations.sql');
    expect(productionApplied).toContain('20261207110000_guard_noncard_loan_payments.sql');
    expect(productionApplied).toContain('20261208200000_guard_grouped_personal_allocations.sql');
  });


  it('preserves owner-scoped durable artwork reservation identity and local PostgreSQL proof',()=>{
    const migration='supabase/migrations/20261125090000_add_artwork_upload_intents.sql';
    const sql=readFileSync(migration,'utf8');
    const smoke=readFileSync('scripts/app-lock-local-postgres-smoke.sh','utf8');
    const owner=readFileSync('scripts/recovery-fixtures/artwork-upload-intent-owner.sql','utf8');
    const denied=readFileSync('scripts/recovery-fixtures/artwork-upload-intent-denied.sql','utf8');
    expect(productionApplied).toContain('20261125090000_add_artwork_upload_intents.sql');
    // A literal replacement string can collapse a paired SQL dollar quote.
    // Check the surrounding smoke driver as well as the included SQL files.
    for(const source of [sql,smoke,owner,denied]){
      expect(source.split('\n').filter(line=>/\b(?:do|as)\s+[$](?![$])(?:\s|$)|^\s*(?:end\s+)?[$];\s*$/i.test(line))).toEqual([]);
      expect((source.match(/[$][$]/g)??[]).length%2).toBe(0);
    }
    expect(sql).toContain('asset_key text not null unique');
    expect(sql).toContain("where disposition='pending'");
    expect(sql).toContain('on public.rheomiq_artwork_upload_intents(owner_user_id,kind,target_id,role,variant)');
    expect(sql.match(/select public\.rheomiq_is_owner_aal2\(\)/g)).toHaveLength(4);
    expect(sql).toContain('grant update (disposition,dispatch_claimed,registration_recorded)');
    expect(sql).toContain('ARTWORK_UPLOAD_REGISTRATION_FENCED');
    expect(sql).toContain('ARTWORK_UPLOAD_RETIREMENT_FORBIDDEN');
    expect(sql).toContain('where asset_key=new.asset_key for update');
    expect(sql).toContain('ARTWORK_UPLOAD_DISPATCH_UNRESOLVED');
    expect(sql).toContain('ARTWORK_UPLOAD_ACK_UNPROVEN');
    expect(sql).toContain('ARTWORK_UPLOAD_DISPATCH_INVALID');
    expect(sql).toContain('ARTWORK_UPLOAD_INTENT_TERMINAL');
    expect(sql).toContain('ARTWORK_UPLOAD_INTENT_IMMUTABLE');
    expect(sql).not.toMatch(/security\s+definer|grant\s+delete|on delete cascade|delete\s+from|truncate\s/i);
    expect(smoke).toContain('\\i '+migration);
    expect(smoke).toContain('\\i scripts/recovery-fixtures/artwork-upload-intent-owner.sql');
    expect(smoke.split('\\i scripts/recovery-fixtures/artwork-upload-intent-denied.sql')).toHaveLength(4);
    for(const marker of [
      'Artwork intent unavailable to independently active owner session',
      'Second pending artwork intent for same slot was accepted',
      'Retired artwork asset key was reused',
      'Retired artwork intent ID was reused',
      'Terminal artwork intent reopened',
      'Owner deleted artwork intent tombstone',
      'Artwork intent fingerprint rewritten',
      'Undispatched artwork intent acknowledged',
      'Artwork claim and terminal transition combined',
      'Artwork dispatch claim replay accepted',
      'Artwork dispatch claim reset',
      'Claimed artwork intent abandoned',
      'Claimed artwork without registry or object acknowledged',
      'Abandoned artwork intent claimed',
      'Registration marker forged without matching registry',
      'Retired recurring registration was accepted',
      'Retired provider registration was accepted',
      'Mismatched claimed provider registration accepted',
      'Registration marker did not commit with registry',
      'Registration marker reset',
      'Registered intent retired',
    ])expect(owner).toContain(marker);
    for(const marker of ['Unauthorized session read artwork intents','Unauthorized session reserved artwork intent',
      'Unauthorized session closed artwork intent','Unauthorized session claimed artwork dispatch','Unauthorized session recorded artwork registration','Unauthorized session deleted artwork intent'])expect(denied).toContain(marker);
  });

  it('keeps new cents guard inside the existing authorized revision/history RPC',()=>{
    const sql=readFileSync('supabase/migrations/20261119081500_guard_changed_event_cent_precision.sql','utf8');
    expect(sql).toContain('security invoker');
    // Every helper delimiter must remain a PostgreSQL paired dollar quote.
    expect(sql.split('\n').filter(line=>/ as [$]$/i.test(line))).toEqual([]);
    expect(sql.split('\n').filter(line=>line.trim()==='$;')).toEqual([]);
    const isolatedSql=readFileSync('scripts/recovery-fixtures/finance-event-cents-local.sql','utf8');
    expect(isolatedSql.split('\n').filter(line=>/ as [$]$/i.test(line))).toEqual([]);
    expect(isolatedSql).not.toContain('DO $ BEGIN');
    expect(isolatedSql).not.toContain('END $;');
    expect((isolatedSql.match(/[$][$]/g)??[]).length%2).toBe(0);
    expect((sql.match(/[$][$]/g)??[]).length%2).toBe(0);
    expect(sql).not.toContain('security definer');
    expect(sql).toContain('perform public.rheomiq_history_ensure_cursor();');
    expect(sql).toContain('perform private.rheomiq_guard_mutable_receivable_chronology(');
    expect(sql).toContain('perform private.rheomiq_guard_changed_event_cents(');
    expect(sql).toContain('perform private.rheomiq_guard_changed_draft_cents(');
    expect(sql).toContain("v_current.data->'seed',v_current_full_state,p_state");
    expect(sql).toContain('revoke all on function private.rheomiq_guard_changed_draft_cents(jsonb,jsonb,jsonb) from public,anon;');
    expect(sql.indexOf('perform private.rheomiq_guard_changed_draft_cents(')).toBeLessThan(sql.indexOf('perform private.rheomiq_ledger_apply_state('));
    expect(sql.indexOf('perform private.rheomiq_guard_changed_event_cents(')).toBeLessThan(sql.indexOf('perform private.rheomiq_ledger_apply_state('));
    expect(sql).toContain('revoke all on function private.rheomiq_guard_changed_event_cents(jsonb,jsonb) from public,anon;');
  });

  it('preflights the M1/M5 disposable SQL fixtures and matching advisory semantics',()=>{
    for(const file of [
      'scripts/recovery-fixtures/shared-purchase-groups-local.sql',
      'scripts/recovery-fixtures/confirmed-legacy-allocations-local.sql',
      'supabase/migrations/20261207094500_guard_shared_purchase_groups.sql',
      'supabase/migrations/20261208200000_guard_grouped_personal_allocations.sql',
      'supabase/migrations/20261207100000_guard_confirmed_legacy_allocations.sql',
    ]){
      const sql=readFileSync(file,'utf8');
      expect(sql.split('\n').filter(line=>/\b(?:do|as)\s+[$](?![$])(?:\s|$)|^\s*(?:end\s+)?[$];\s*$/i.test(line)),file).toEqual([]);
      expect((sql.match(/[$][$]/g)??[]).length%2,file).toBe(0);
      if(file.startsWith('scripts/')){
        expect(sql.match(/\bdo [$][$]/gi),file).toHaveLength(1);
        expect(sql.match(/^end [$][$];$/gmi),file).toHaveLength(1);
      }
    }
    const grouped=readFileSync('supabase/migrations/20261208200000_guard_grouped_personal_allocations.sql','utf8');
    const smoke=readFileSync('scripts/finance-event-cents-local-postgres-smoke.sh','utf8');
    expect(smoke.indexOf('20261208200000_guard_grouped_personal_allocations.sql')).toBeGreaterThan(smoke.indexOf('20261207094500_guard_shared_purchase_groups.sql'));
    expect(smoke.indexOf('20261208200000_guard_grouped_personal_allocations.sql')).toBeLessThan(smoke.indexOf('scripts/recovery-fixtures/shared-purchase-groups-local.sql'));
    expect(grouped).toContain("coalesce(v_own->>'kind','') not in ('expense','split')");
    expect(grouped).toContain('INVALID_SHARED_PURCHASE_SPLIT');
    expect(grouped).toContain("v_total_cents<>round((v_own->>'amount')::numeric*100)");
    expect(grouped).not.toMatch(/security\s+definer|delete\s+from|truncate\s+|drop\s+table/i);
    const allocations=readFileSync('supabase/migrations/20261207100000_guard_confirmed_legacy_allocations.sql','utf8');
    expect(allocations).toContain("elsif v_review is null and coalesce(v_row->>'category','') ~* '^\\s*pay\\s*(?:&\\s*)?save\\s*$' then");
    expect(allocations).not.toContain("concat_ws(' ',v_row->>'note',v_row->>'category')");
  });

  it('guards legacy provider SELECT policies without mutating finance records or removing owner access',()=>{
    const sql=readFileSync('supabase/migrations/20261122080000_restrict_provider_catalog_to_owner_aal2.sql','utf8');
    const smoke=readFileSync('scripts/app-lock-local-postgres-smoke.sh','utf8');
    expect(productionApplied).toContain('20261122080000_restrict_provider_catalog_to_owner_aal2.sql');
    for(const name of ['rheomiq_financial_providers','rheomiq_financial_provider_assets']){
      expect(sql).toContain('drop policy if exists '+name+'_authenticated_read');
      expect(sql).toContain('on public.'+name);
      expect(sql).toContain('create policy '+name+'_owner_aal2_select');
    }
    expect(sql.match(/for select to authenticated/g)).toHaveLength(2);
    expect(sql.match(/select public\.rheomiq_is_owner_aal2\(\)/g)).toHaveLength(2);
    expect(sql).toContain('using (active = true and (select public.rheomiq_is_owner_aal2()))');
    expect(sql).not.toMatch(/delete\s+from|truncate\s+|drop\s+table|security\s+definer|revoke\s+select/i);
    expect(smoke).toContain('\\i supabase/migrations/20261122080000_restrict_provider_catalog_to_owner_aal2.sql');
    for(const marker of [
      'Owner AAL2 provider catalog RLS positive control failed',
      'Owner AAL2 provider asset RLS positive control failed',
      'Locked owner read provider catalog',
      'Owner unlocked provider registry read failed',
      'AAL1 read the protected provider catalog',
      'Non-owner AAL2 read protected provider catalog records',
      'Revoked owner AAL2 read protected provider catalog records',
    ])expect(smoke).toContain(marker);
  });

  it('tracks the relational cutover and provider management as production-applied history',()=>{
    expect(productionApplied).toContain('20260930122054_relational_finance_ledger_cutover.sql');
    expect(productionApplied).toContain('20260930195848_enable_user_managed_provider_assets.sql');
    expect(productionApplied).toContain('20261001192135_manage_financial_provider_assets.sql');
    expect(productionApplied).toContain('20261008165700_add_recurring_service_assets.sql');
    expect(productionApplied).toContain('20261009190000_allow_recurring_service_asset_storage_owner_read.sql');
    expect(productionApplied).toContain('20261010013500_atomic_card_vault_cleanup.sql');
    expect(productionApplied).toContain('20261010145500_guard_pending_card_secret_cleanup_intent.sql');
    expect(productionApplied).toContain('20261019110000_protect_irreversible_history_boundaries.sql');
    expect(productionApplied).toContain('20261022213500_expand_budget_scope_to_subcategories.sql');
    expect(productionApplied).toContain('20261024150000_add_device_details_and_nicknames.sql');
    expect(productionApplied).toContain('20261024160000_shared_owner_app_lock.sql');
    expect(productionApplied).toContain('20261105204000_guard_stale_import_revision.sql');
    expect(productionApplied).toContain('20261112220000_guard_mutable_receivable_chronology.sql');
    expect(productionApplied).toContain('20261119081500_guard_changed_event_cent_precision.sql');
    expect(releasePending).not.toContain('20261119081500_guard_changed_event_cent_precision.sql');
    expect(releasePending).not.toContain('20261112220000_guard_mutable_receivable_chronology.sql');
    expect(releasePending).not.toContain('20261105204000_guard_stale_import_revision.sql');
  });

  it('keeps formerly release-pending migrations represented as production-applied history',()=>{
    const device=readFileSync('supabase/migrations/20260904083000_add_device_session_registry.sql','utf8');
    const brandRefresh=readFileSync('supabase/migrations/20260905020000_refresh_financial_provider_brand_assets.sql','utf8');
    expect(device).toContain('create table if not exists public.myfinhub_device_sessions');
    expect(device).toContain('and public.myfinhub_session_is_active()');
    expect(brandRefresh).toContain("when 'piraeus' then 'generic'");
    expect(brandRefresh).toContain("when 'eurobank' then 'generic'");
  });

  it('back-syncs the production-only provider asset registry schema without embedding production asset bytes in its original schema migration',()=>{
    const assets=readFileSync('supabase/migrations/20260905004603_add_financial_provider_assets.sql','utf8');
    expect(assets).toContain('create table if not exists public.rheomiq_financial_provider_assets');
    expect(assets).toContain('content bytea not null');
    expect(assets).toContain('enable row level security');
    expect(assets).toContain('grant select on table public.rheomiq_financial_provider_assets to authenticated');
    expect(assets).not.toMatch(/insert\s+into\s+public\.rheomiq_financial_provider_assets/i);
  });

  it('tracks provider artwork as user-managed Storage assets without mandatory provenance',()=>{
    const assets=readFileSync('supabase/migrations/20260930195848_enable_user_managed_provider_assets.sql','utf8');
    expect(assets).toContain("alter column legacy_content drop not null");
    expect(assets).toContain("'user-managed'");
    expect(assets).toContain("'card-mark'::text");
    expect(assets).toContain("storage_bucket = 'financial-provider-assets'");
    expect(assets).toContain("source/provenance metadata is optional");
    expect(assets).toContain("magenta-pay-logo-universal");
  });

  it('keeps the final provider/history health contract represented as a forward migration',()=>{
    const health=readFileSync('supabase/migrations/20260930115252_fix_database_health_history_state_check.sql','utf8');
    expect(health).toContain("'productionReady'");
    expect(health).toContain("'unbalanced_internal_events'");
    expect(health).toContain("'history_current_point_state_mismatches'");
    expect(health).not.toContain('security definer');
  });
});


describe('M4b non-card liability migration source boundary',()=>{
  it('adds only the intended guards to the existing protected SQL writers',()=>{
    const read=(name:string)=>readFileSync('supabase/migrations/'+name,'utf8');
    const sql=read('20261207110000_guard_noncard_loan_payments.sql');
    const previous=read('20261207100000_guard_confirmed_legacy_allocations.sql');
    const writer=read('20261207094500_guard_shared_purchase_groups.sql');
    const history=read('20261019110000_protect_irreversible_history_boundaries.sql');
    const from=(text:string,start:string,end:string)=>text.slice(text.indexOf(start),text.lastIndexOf(end)).trim();
    const publicStart='create or replace function public.rheomiq_save_mutable_state_history(';
    const historyStart='create or replace function public.rheomiq_move_history(';
    const writerStart='create or replace function private.rheomiq_ledger_apply_state(';
    const withoutFullGuard=(text:string)=>text.split('\n').filter(line=>!line.includes('perform private.rheomiq_guard_loan_liability(')).join('\n');
    expect(withoutFullGuard(from(sql,publicStart,historyStart))).toBe(from(previous,publicStart,'commit;'));
    expect(from(sql,writerStart,publicStart).replace('  perform private.rheomiq_guard_loan_event_shape(p_state);\n\n','')).toBe(from(writer,writerStart,'commit;'));
    expect(withoutFullGuard(from(sql,historyStart,'commit;'))).toBe(from(history,historyStart,'create or replace function public.rheomiq_history_payload('));
    expect(sql.match(/perform private\.rheomiq_guard_loan_liability\(/g)).toHaveLength(4);
    expect(sql).not.toMatch(/security\s+definer/i);
    expect(sql).toContain("'card_payment','loan_payment','reconciliation'");
    expect((sql.match(/[$][$]/g)??[]).length%2).toBe(0);
    expect(readFileSync('scripts/finance-event-cents-local-postgres-smoke.sh','utf8')).toContain('scripts/recovery-fixtures/noncard-loan-payments-local.sql');
  });
});
