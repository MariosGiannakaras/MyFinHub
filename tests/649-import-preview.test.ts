import {describe,expect,it} from 'vitest';
import {previewFinanceImport} from '../src/lib/importPreview.js';
import {qaFinanceData} from '../src/qaFixture.js';
import {readFileSync} from 'node:fs';

const settings=readFileSync(new URL('../src/pages/SettingsPage.tsx',import.meta.url),'utf8');
const browser=readFileSync(new URL('../scripts/settings-tabs-qa.mjs',import.meta.url),'utf8');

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
