import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const workspace=read('src/components/TransactionRulesWorkspace.tsx');
const ruleEngine=read('src/lib/transactionRules.ts');
const categorySelect=read('src/components/CategorySelectInput.tsx');
const settings=read('src/pages/SettingsPage.tsx');
const rendered=read('scripts/budget-rules-qa.mjs');
const realBrowser=read('scripts/real-stack-browser-e2e.ts');
const css=read('src/components/TransactionRulesWorkspace.css');
const mobileDomainCss=read('src/styles/mobile-finance-domain-layouts.css');

describe('Settings Rules workspace source contract',()=>{
  it('uses the canonical transaction-rule engine without changing history',()=>{
    expect(workspace).toContain('normalizeTransactionRule');
    expect(workspace).toContain('transactionRuleMatchingEvents');
    expect(workspace).toContain('onUpsertRule(next)');
    expect(workspace).toContain('performDurably');
    expect(workspace).toContain('if(await performDurably(()=>onUpsertRule(next),setRuleError))clearEditor(false)');
    expect(workspace).toContain('busy={busy}');
    expect(workspace).toContain('error={deleteError}');
    expect(workspace.match(/disabled={busy}/g)?.length).toBeGreaterThanOrEqual(15);
    expect(workspace).toContain('<AppSelectInput wrapSelectedLabel disabled={busy}');
    expect(workspace).toContain('<CategorySelectInput wrapSelectedLabel disabled={busy}');
    expect(workspace).toContain('<AppTextInput disabled={busy}');
    expect(rendered).toContain('settings-rules-pending-receipt-desktop');
    expect(rendered).toContain('settings-rules-receipt-committed-desktop');
    expect(workspace).toContain('setDeleteRuleTarget(rule)');
    expect(workspace).toContain('<ConfirmDialog');
    expect(workspace).toContain('onDeleteRule(id)');
    expect(settings).toContain('const deleteRule=(id:string)=>onFinanceDurably');
    expect(settings).toContain('const reorderRule=(id:string,direction:-1|1)=>onFinanceDurably');
    expect(workspace).toContain('Δεν αλλάζει καμία από αυτές');
  });

  it('presents a human when-then builder and one shared taxonomy-backed category control',()=>{
    expect(workspace).toContain('Κανόνες νέων κινήσεων');
    expect(workspace).toContain('Όταν η περιγραφή');
    expect(workspace).toContain('<span>Κατηγορία / υποκατηγορία</span>');
    expect(workspace).toContain('<CategorySelectInput');
    expect(workspace).toContain('subcategory={ruleSubcategory}');
    expect(workspace).toContain('Πότε να λειτουργεί');
    expect(workspace).toContain('ruleScopeChoice(rule.scopes)');
    expect(workspace).toContain('scopesForRuleChoice(ruleScope)');
    for(const choice of ['manual+imported','manual+review','imported+review'])expect(workspace).toContain('value="'+choice+'"');
    expect(workspace).toContain("categoryTree(data.state.settings,'expense')");
    expect(categorySelect).toContain('data-option-level="category"');
    expect(categorySelect).toContain('data-option-level="subcategory"');
    expect(workspace).not.toContain('First match wins');
    expect(workspace).not.toContain('Προτεραιότητα');
  });

  it('uses expense-only taxonomy without accidentally reclassifying income',()=>{
    expect(workspace).toContain("categoryTree(data.state.settings,'expense')");
    expect(workspace).toContain('τα έσοδα διατηρούν τη δική τους κατηγορία');
    expect(ruleEngine).toContain("event.kind === 'income' && (rule.action.category || rule.action.subcategory)");
    expect(ruleEngine).toContain('expenseCategoryAction && winner.action.category');
    expect(ruleEngine).toContain('expenseCategoryAction && winner.action.subcategory');
  });

  it('keeps rule order, pause, edit and invalid-state controls explicit',()=>{
    expect(workspace).toContain('moveRule(index,-1)');
    expect(workspace).toContain('moveRule(index,1)');
    expect(workspace).toContain('onReorderRule(rules[index].id,direction)');
    expect(workspace).toContain('MAX_TRANSACTION_RULES');
    expect(settings).toContain('appendTransactionRule(rules,rule,new Date().toISOString())');
    expect(settings).toContain('onFinanceDurably(current=>');
    expect(settings).toContain('onUpsertRule={saveRule}');
    expect(workspace).not.toContain('(floor+afterTarget.priority)/2');
    expect(workspace).not.toContain('(floor+afterCurrent.priority)/2');
    expect(workspace).toContain("rule.enabled?'Παύση':'Ενεργοποίηση'");
    expect(workspace).toContain('Χρειάζεται έλεγχο');
    expect(workspace).toContain('Επεξεργασία αυτοματισμού');
    expect(workspace).toContain('Διαγραφή αυτοματισμού');
    expect(workspace).toContain('Διαγραφή κανόνα;');
  });

  it('locks dual-scope edit/reload behavior in both synthetic and real owner+AAL2 browser evidence',()=>{
    expect(rendered).toContain("selectOwnedOption('Πότε να λειτουργεί','Καταχώριση και εισαγωγή')");
    expect(rendered).toContain('advanced-automations-two-scope-edit-desktop');
    expect(rendered).toContain('Reports does not expose a duplicate automation editor');
    expect(realBrowser).toContain('dual-scope rule persisted in owner+AAL2 FinanceData');
    expect(realBrowser).toContain('unrelated rule edit retains the dual-scope persisted contract');
    expect(realBrowser).toContain('rule-two-scope-edit-persisted');
    expect(realBrowser).toContain('rule-delete-durable-persisted');
    expect(rendered).toContain('settings-rules-rejected-create-desktop');
    expect(rendered).toContain('settings-rules-rejected-delete-desktop');
  });

  it('is the dedicated Settings Rules surface while budgets remain elsewhere',()=>{
    expect(settings).toContain("import { TransactionRulesWorkspace } from '../components/TransactionRulesWorkspace';");
    expect(settings).toContain('<TransactionRulesWorkspace privacyVisible={privacyVisible} data={data}');
    expect(settings).not.toContain('view="rules"');
  });

  it('uses the shared modal and app-owned form primitives instead of page-local control styling',()=>{
    expect(workspace).toContain("import { useModalFocus } from '../hooks/useModalFocus';");
    expect(workspace).toContain("const[editorOpen,setEditorOpen]=useState(false)");
    expect(workspace).toContain('className="editor-backdrop rules-editor-backdrop"');
    expect(workspace).toContain('className="panel surface-raised editor-dialog rules-editor"');
    expect(workspace).toContain('<AppSelectInput');
    expect(workspace).toContain('<AppTextInput');
    expect(workspace).toContain('<CategorySelectInput');
    expect(workspace).not.toContain('<select');
    expect(workspace).not.toContain('rules-list-section rule-editor-grid');
    expect(css).not.toContain('.owned-input{');
    expect(css).not.toContain('.owned-input-shell>.owned-input');
    expect(css).not.toMatch(/\.rules-(?:name-field|builder-fields)[^{]*input\s*\{[^}]*border:/);
  });

  it('keeps compact desktop order controls and 44px touch targets on mobile',()=>{
    expect(css).toContain('height:24px;min-height:24px');
    expect(css).toContain('width:44px;height:44px;min-height:44px');
  });

  it('bounds large rule collections with progressive disclosure',()=>{
    expect(workspace).toContain('const RULE_PAGE_SIZE=24');
    expect(workspace).toContain('const visibleRules=rules.slice(0,visibleRuleCount)');
    expect(workspace).toContain('className="rule-settings-more"');
    expect(workspace).toContain('setVisibleRuleCount(count=>Math.min(count+RULE_PAGE_SIZE,rules.length))');
  });


  it('keeps shared mobile editor chrome theme-semantic in dark mode',()=>{
    expect(mobileDomainCss).toContain('background:var(--surface-elevated,var(--surface,#fff))!important');
    expect(mobileDomainCss).toContain('.editor-dialog .panel-head{position:sticky;top:0;z-index:2;background:var(--surface-elevated,var(--surface,#fff))');
    expect(mobileDomainCss).toContain('background:linear-gradient(180deg,transparent,var(--surface-elevated,var(--surface,#fff)) 28%)');
    expect(mobileDomainCss).not.toContain('.editor-dialog{border-radius:22px 22px 0 0!important;padding:14px 13px calc(14px + env(safe-area-inset-bottom,0px))!important;background:rgba(248,251,255,.99)!important}');
  });

});
