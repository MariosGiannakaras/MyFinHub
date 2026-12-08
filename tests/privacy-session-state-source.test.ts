import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const dashboard=readFileSync(new URL('../src/pages/DashboardPage.tsx',import.meta.url),'utf8');
const lending=readFileSync(new URL('../src/pages/LendingPage.tsx',import.meta.url),'utf8');
const reports=readFileSync(new URL('../src/pages/ReportsPage.tsx',import.meta.url),'utf8');
const attention=readFileSync(new URL('../src/pages/AttentionPage.tsx',import.meta.url),'utf8');
const recurring=readFileSync(new URL('../src/pages/RecurringPage.tsx',import.meta.url),'utf8');
const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');

describe('shared session privacy contract',()=>{
  it('owns one non-persisted visibility state in the app and passes it to every sensitive surface',()=>{
    expect(app).toContain('const [privacyVisible,setPrivacyVisible]=useState(false)');
    for(const surface of ['DashboardPage','LendingPage','ReportsPage','AttentionPage','RecurringPage']){
      const tagStart=app.indexOf('<'+surface);
      expect(tagStart).toBeGreaterThan(-1);
      const tagEnd=app.indexOf('/>',tagStart);
      const tag=app.slice(tagStart,tagEnd+2);
      expect(tag).toContain('privacyVisible={privacyVisible}');
      expect(tag).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    }
    expect(app).not.toContain('settings:{...current.state.settings,privacyVisible');
  });

  it('makes the migrated page toggles consume the shared prop rather than local privacy state',()=>{
    for(const source of [dashboard,lending,reports,attention,recurring]){
      expect(source).toContain('privacyVisible');
      expect(source).toContain('onPrivacyVisibleChange');
      expect(source).not.toMatch(/useState\([^\n]*privacy/i);
    }
  });

  it('masks Dashboard money across primary, secondary, activity, summary and category surfaces (#649 I04.02)',()=>{
    expect(dashboard).toContain("data-balance-visibility={privacyVisible?'visible':'masked'}");
    expect(dashboard).toContain('privacyMoney(balances[account.id]??0)');
    expect(dashboard).toContain("privacyVisible?movementAmountLabel(item):'•••••• €'");
    expect(dashboard).toContain('privacyMoney(flow.income)');
    expect(dashboard).toContain('privacyMoney(flow.expense)');
    expect(dashboard).toContain('privacyMoney(category.value)');
    expect(dashboard).toContain('dashboard-private-chart-placeholder');
    // Approved relative balance chart remains visible; numeric aria text
    // is emitted only while explicitly revealed.
    expect(dashboard).toContain('privacyVisible?`Τελικό υπόλοιπο');
  });

  it('masks actual and estimated recurring payments in the shared session',()=>{
    expect(recurring).toContain("privacyVisible?money.format(amount):'•••••• €'");
    expect(recurring).toContain('privacyMoney(payment.amount)');
    expect(recurring).toContain('privacyMoney(lastPayment.amount)');
    expect(recurring).toContain('privacyMoney(item.amount)');
    expect(recurring).toContain('privacyVisible={privacyVisible} onPayLoan');
  });

  it('keeps the rendered QA harness on the same shared-state contract',()=>{
    expect(qa).toContain('const [privacyVisible,setPrivacyVisible]=useState(false)');
    expect(qa).toContain('privacyVisible={privacyVisible}');
    expect(qa).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
    const attentionTag=qa.slice(qa.indexOf('<AttentionPage'),qa.indexOf('/>',qa.indexOf('<AttentionPage')));
    expect(attentionTag).toContain('privacyVisible={privacyVisible}');
    const recurringTag=qa.slice(qa.indexOf('<RecurringPage'),qa.indexOf('/>',qa.indexOf('<RecurringPage')));
    expect(recurringTag).toContain('privacyVisible={privacyVisible}');
    expect(recurringTag).toContain('onPrivacyVisibleChange={setPrivacyVisible}');
  });
});
