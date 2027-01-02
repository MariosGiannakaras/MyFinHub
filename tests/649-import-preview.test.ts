import {describe,expect,it} from 'vitest';
import {previewFinanceImport} from '../src/lib/importPreview.js';
import {qaFinanceData} from '../src/qaFixture.js';
import {effectiveLegacyTransactions} from '../src/lib/domain.js';
import {activeRecurringItems} from '../src/lib/recurring.js';
import {readFileSync} from 'node:fs';

const settings=readFileSync(new URL('../src/pages/SettingsPage.tsx',import.meta.url),'utf8');
const browser=readFileSync(new URL('../scripts/settings-tabs-qa.mjs',import.meta.url),'utf8');
const confirm=readFileSync(new URL('../src/components/ConfirmDialog.tsx',import.meta.url),'utf8');
const confirmCss=readFileSync(new URL('../src/styles/confirm-dialog.css',import.meta.url),'utf8');

describe('#649 I18.04 non-destructive import preview',()=>{
  it('previews a genuine finance document without mutating it or posting',()=>{
    const original=qaFinanceData();
    const snapshot=structuredClone(original);
    const preview=previewFinanceImport(original);
    expect(preview).toEqual({
      schemaVersion:3,
      updatedAt:original.updatedAt,
      accountCount:original.seed.accounts.length,
      legacyTransactionCount:original.seed.transactions.length,
      eventCount:original.state.events?.length??0,
    });
    expect(original).toEqual(snapshot);
  });
  it('compares replacement by stable IDs without mutating either document or guessing duplicate purchases',()=>{
    const current=qaFinanceData(),incoming=structuredClone(current);
    const tx={id:'preview-new',date:'2026-08-02',type:'expense' as const,amount:2.5,note:'',category:'Άλλο',accountId:'missing-preview-account'};
    incoming.state.customTransactions=[...incoming.state.customTransactions,tx,tx];
    incoming.seed.snapshots=[{date:'2026-08-01',balances:{'piraeus-payroll':123}}];
    current.seed.snapshots=[{date:'2026-08-01',balances:{'piraeus-payroll':100}}];
    const before=JSON.stringify([current,incoming]);
    const result=previewFinanceImport(incoming,current).comparison;
    expect(result?.transactions.added).toBe(1);
    expect(result?.duplicateIds).toBeGreaterThanOrEqual(1);
    expect(result?.unknownAccountReferences).toBeGreaterThanOrEqual(1);
    expect(result?.unclassifiedExpenses).toBeGreaterThanOrEqual(1);
    expect(result?.changedSnapshotAccounts).toBe(1);
    expect(result?.currentUpdatedAt).toBe(current.updatedAt);
    expect(JSON.stringify([current,incoming])).toBe(before);
  });
  it('compares effective account fields, not just partial override objects',()=>{
    const current=qaFinanceData(),incoming=structuredClone(current);
    const id=current.seed.accounts[0].id;
    const original=current.seed.accounts[0];
    current.state.settings.accountOverrides={...(current.state.settings.accountOverrides??{}),[id]:{name:original.name} as typeof original};
    incoming.state.settings.accountOverrides={...(incoming.state.settings.accountOverrides??{})};
    delete incoming.state.settings.accountOverrides[id];
    expect(previewFinanceImport(incoming,current).comparison?.accounts.changed).toBe(0);
    incoming.state.settings.accountOverrides[id]={name:'QA changed account'} as typeof original;
    expect(previewFinanceImport(incoming,current).comparison?.accounts.changed).toBe(1);
  });
  it.each(['array','record'] as const)('compares only effective seeded overrides and tombstones, preserving custom rows (%s)',shape=>{
    const current=qaFinanceData();
    const base={id:'preview-seed-hidden',date:'2026-08-02',type:'expense' as const,amount:2.5,note:'QA',category:'Άλλο',accountId:'piraeus-payroll'};
    const kept={...base,id:'preview-seed-kept'};
    const custom={...base,id:'preview-custom',amount:3};
    current.seed.transactions=[base,kept];
    current.state.customTransactions=[custom];current.state.overrides={};current.state.deleted=[];
    current.state.events=[];current.state.reviewDecisions={};
    const recurring={...current.state.recurringCustom[0],id:'preview-custom-recurring',active:true,status:'active' as const};
    const seededRecurring={...recurring,id:'preview-seed-recurring'};
    current.seed.recurring=[seededRecurring];current.state.recurringCustom=[recurring];current.state.recurringOverrides={};
    const incoming=structuredClone(current);
    incoming.state.deleted=shape==='array'?[base.id,custom.id]:{[base.id]:true,[custom.id]:true,[kept.id]:false};
    incoming.state.overrides={[custom.id]:{...custom,amount:99},[kept.id]:{...kept,amount:7}};
    incoming.state.recurringOverrides={
      [recurring.id]:{...recurring,active:false,status:'stopped'},
      [seededRecurring.id]:{...seededRecurring,active:false,status:'stopped'},
    };
    const before=JSON.stringify([current,incoming]);
    expect(effectiveLegacyTransactions(incoming).map(row=>[row.id,row.amount])).toEqual([[kept.id,7],[custom.id,3]]);
    expect(activeRecurringItems(current).map(row=>row.id)).toEqual([seededRecurring.id,recurring.id]);
    expect(activeRecurringItems(incoming).map(row=>row.id)).toEqual([recurring.id]);
    const result=previewFinanceImport(incoming,current).comparison;
    expect(result?.transactions).toEqual({added:0,removed:1,changed:1});
    expect(result?.recurring).toEqual({added:0,removed:0,changed:1});
    expect(result?.currentActiveRecurring).toBe(2);
    expect(result?.incomingActiveRecurring).toBe(1);
    expect(JSON.stringify([current,incoming])).toBe(before);
  });
  it('still warns about a hidden seed and custom duplicate without hiding the custom row',()=>{
    const current=qaFinanceData(),incoming=structuredClone(current);
    const row={...current.seed.transactions[0],id:'preview-ambiguous-id'};
    incoming.seed.transactions=[...incoming.seed.transactions,row];
    incoming.state.customTransactions=[...incoming.state.customTransactions,row];
    incoming.state.deleted=[row.id];
    const result=previewFinanceImport(incoming,current).comparison;
    expect(result?.transactions.added).toBe(1);
    expect(result?.duplicateIds).toBe((previewFinanceImport(current,current).comparison?.duplicateIds??0)+1);
  });
  it('rejects malformed, incomplete and future-version JSON locally without claiming full server validation',()=>{
    const data=qaFinanceData();
    expect(()=>previewFinanceImport(null)).toThrow('βασική δομή');
    expect(()=>previewFinanceImport({...data,seed:undefined})).toThrow('βασική δομή');
    expect(()=>previewFinanceImport({...data,seed:{...data.seed,accounts:undefined}})).toThrow('βασική δομή');
    expect(()=>previewFinanceImport({...data,schemaVersion:99})).toThrow('έκδοση');
    expect(()=>previewFinanceImport({...data,updatedAt:'not-a-timestamp'})).toThrow('ημερομηνία');
    expect(()=>previewFinanceImport({...data,state:{...data.state,events:{}}})).toThrow('βασική δομή');
    expect(previewFinanceImport({...data,state:{...data.state,events:undefined}}).eventCount).toBe(0);
  });
  it('keeps detailed import comparison in the active shared confirmation, not the inert workspace',()=>{
    const card=settings.slice(settings.indexOf('className="panel settings-data-action-card settings-data-import-card"'),settings.indexOf('<DesktopBackupPanel'));
    const importDialog=settings.slice(settings.indexOf('title="Εισαγωγή δεδομένων από JSON;"'));
    expect(card).not.toContain('settings-import-preview');
    expect(importDialog).toContain('details={pendingImportFile&&importPreview?');
    expect(importDialog).toContain('className="settings-import-preview" role="status"');
    expect(confirm).toContain('className="app-confirm-details" role="region"');
    expect(confirm).toContain('tabIndex={0}>{details}');
    expect(confirm.indexOf('{details}</div>')).toBeLessThan(confirm.indexOf('<footer>'));
    expect(confirm).toContain('preferredFocus=\'[data-autofocus="true"]\'');
    expect(confirmCss).toContain('[data-has-details="true"]>header p{display:block}');
    expect(browser).toContain('every warning/row is fully readable when scrolled');
    expect(browser).toContain('Shift+Tab reaches named review details before destructive submission');
    expect(browser).toContain("checkImportPreviewPaint('short 320px dark')");
  });
  it('checks file text before opening destructive confirmation and retains server authority',()=>{
    expect(settings.indexOf('previewFinanceImport(JSON.parse(await file.text()),data)')).toBeLessThan(settings.indexOf('setPendingImportFile(file)'));
    expect(settings).toContain('role="status"><strong>Προεπισκόπηση επιλεγμένου JSON');
    expect(settings).toContain('Προκαταρκτικός έλεγχος');
    expect(settings).toContain('Η πλήρης επικύρωση πραγματοποιείται από τη βάση');
    expect(settings).toContain('const result=await onImport(JSON.parse(await file.text()))');
    expect(browser).toContain('settings-json-import-malformed-error-desktop');
    expect(browser).toContain('malformed JSON rejected before confirmation');
    expect(browser).toContain('mobile import shows the same bounded preview before confirmation');
  });
});
