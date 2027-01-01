import { describe,expect,it } from 'vitest';
import { readFileSync } from 'node:fs';

const read=(path:string)=>readFileSync(new URL(path,import.meta.url),'utf8');
const dashboard=read('../src/pages/DashboardPage.tsx');
const desktop=read('../src/pages/DashboardCompletion.css');
const app=read('../src/App.tsx');
const qa=read('../src/qa.tsx');
const ledger=read('../src/pages/TransactionsPage.tsx');
const card=dashboard.slice(dashboard.indexOf('const series=primaryHistory'),dashboard.indexOf('})}',dashboard.indexOf('const series=primaryHistory')));

describe('Desktop primary account card reconciliation (#597)',()=>{
  it('keeps a common 30-day delta on all cards plus the distinct savings target',()=>{
    expect(card).toContain('approved-account-delta-period');
    expect(card).toContain('30ημ.');
    expect(card).toContain('approved-account-context');
    expect(card).toContain('savings-target');
    expect(card).toContain('savings-legend');
    expect(card).toContain('accountSavingsGoal?.targetAmount');
    expect(dashboard).toContain("privacyMoney(currentBalance)");
    expect(dashboard).toContain("const privacyMoney=(value:number)=>privacyVisible?money.format(value):'•••••• €'");
  });

  it('preserves the visible chart while masking only monetary accessibility text',()=>{
    expect(card).toContain('AccountBalanceChart series={series}');
    expect(card).toContain("privacyVisible?\`Τελικό υπόλοιπο");
    expect(card).toContain("historyFlat?'Σταθερό υπόλοιπο. ':'");
    expect(card).toContain('title={accountLabel}');
    expect(card).toContain('AccountIban accountId={account.id}');
  });

  it('keeps account/chart column allocation in its single canonical Dashboard owner',()=>{
    const fidelity=read('../src/styles/dashboard-desktop-fidelity.css');
    const alignment=read('../src/styles/dashboard-desktop-alignment.css');
    expect(desktop).toContain('grid-template-columns:minmax(0,1fr) minmax(0,1.08fr)!important');
    expect(fidelity).not.toContain('grid-template-columns:minmax(176px,1.06fr) minmax(132px,.94fr)!important');
    expect(alignment).not.toContain('grid-template-columns:minmax(112px,.72fr) minmax(150px,1.28fr)!important');
  });

  it('keeps large revealed financial values inside their account chart/value grid',()=>{
    expect(card).toContain("data-balance-visibility={privacyVisible?'visible':'masked'}");
    expect(desktop).toContain('[data-balance-visibility="visible"] .approved-account-body{height:auto!important;min-height:83px;overflow:visible}');
    expect(desktop).toContain('[data-balance-visibility="visible"] .approved-balance{white-space:normal;overflow-wrap:anywhere}');
    expect(desktop).toContain('grid-template-columns:minmax(0,1fr) minmax(0,1.08fr)!important');
  });

  it('verifies real chart/value geometry and complete five-row activity in Chromium',()=>{
    const qa=read('../scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(qa).toContain('dashboard-revealed-large-balance-stress');
    expect(qa).toContain('stressBalance?.fullText&&stressBalance.noOverlap&&stressBalance.valueFits');
    expect(qa).toContain('readableActivity.movementTitles&&readableActivity.upcomingTitles');
  });

  it('retains full text access to visually condensed finance activity',()=>{
    expect(dashboard).toContain('<b title={item.note}>{item.note}</b>');
    expect(dashboard).toContain("<small title={item.kind==='refund'?eventKindLabel('refund')+' · '+item.category:item.category}>");
    expect(dashboard).toContain("{item.kind==='refund'?eventKindLabel('refund')+' · ':''}{item.category}");
    expect(dashboard).toContain('<b title={item.name}>{item.name}</b>');
    expect(dashboard).toContain('movements.slice(0,5)');
    expect(dashboard).toContain('Προβολή όλων των κινήσεων');
  });

  it('uses existing transaction account filter and permits clearing it',()=>{
    expect(card).toContain('onTransactions(account.id)');
    expect(card).toContain('Συναλλαγές για');
    for(const shell of [app,qa]){
      expect(shell).toContain("setDashboardAccountId(accountId??null)");
      expect(shell).toContain("dashboardAccountFocusKey={dashboardAccountFocusKey}");
      expect(shell).toContain("if(page!=='transactions')setDashboardAccountId(null)");
    }
    expect(ledger).toContain("setAccount(dashboardAccountId??'all')");
    expect(ledger).toContain("dashboardAccountFocusKey");
    expect(ledger).toContain("<option value=\"all\">Όλοι οι λογαριασμοί</option>");
    expect(ledger).toContain("(account==='all'||r.accountIds.includes(account))");
  });

  it('preserves the complete masked identifier and copy target in the smallest mobile account cards',()=>{
    const qa=read('../scripts/shell-dashboard-hierarchy-qa.mjs');
    expect(desktop).toContain('@media(max-width:360px)');
    expect(desktop).toContain('.approved-account-card .account-iban-dashboard:has(.account-iban-copy)');
    expect(desktop).toContain('min-height:49px');
    expect(desktop).toContain('justify-self:end');
    expect(qa).toContain('await viewport(320,740,true)');
    expect(qa).toContain("for(const theme of ['light','dark'])");
    expect(qa).toContain("for(const variant of ['default','extreme'])");
    expect(qa).toContain('value.scrollWidth<=value.clientWidth+1&&contains(text,glyphs)');
    expect(qa).toContain('button.width>=48&&button.height>=48&&contains(outer,button)');
    expect(qa).toContain('account.masked&&account.complete&&account.button&&account.contained&&account.separate');
  });

  it('allocates the full card width to two equally sized actions and prevents absolute IBAN overlap',()=>{
    expect(desktop).toContain('grid-template-columns:repeat(2,minmax(0,1fr))');
    expect(desktop).toContain('grid-template-columns:minmax(0,1fr) minmax(0,1.08fr)!important');
    expect(desktop).toContain('.approved-account-card .account-iban-dashboard .account-iban-copy');
    expect(desktop).toContain('position:static!important');
    expect(desktop).toContain('.approved-account-card .dashboard-account-history');
  });
});
