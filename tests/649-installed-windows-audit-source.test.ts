import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

describe('installed Windows audit regression contracts',()=>{
  it('WIN-01 uses semantic theme surfaces and placeholder colors',()=>{
    const css=read('src/styles/route-skeleton-system.css');
    expect(css).toContain('var(--surface-elevated-gradient,var(--surface))');
    expect(css).toContain('var(--surface-inset,var(--surface-2))');
    expect(css).not.toMatch(/#(?:e4ebf5|f4f7fc|f8fbff|edf3fa|e7edf6)/i);
  });
  it('WIN-03 associates and focuses the first invalid field, not every amount',()=>{
    const source=read('src/pages/SavingsPage.tsx');
    for(const field of ['name','amount','deadline']){
      expect(source).toContain("reportGoalFieldError('"+field+"',");
      expect(source).toContain('data-goal-field-input="'+field+'"');
      expect(source).toContain("goalErrorField==='"+field+"'?'savings-goal-editor-error':undefined");
    }
    expect(source).toContain('goalModalRef.current?.querySelector<HTMLInputElement>');
    expect(source).not.toContain('invalid={Boolean(goalError)}');
  });
  it('WIN-10 and WIN-11 retain explicit expansion and create/edit intent',()=>{
    const source=read('src/pages/SavingsPage.tsx');
    expect(source).toContain("goalEditorIntent==='edit'?'Επεξεργασία στόχου'");
    expect(source).toContain("setGoalEditorIntent(goal?'edit':'create')");
    expect(source).toContain("heading.scrollIntoView({block:'center',behavior:'instant'})");
    expect(source).toContain('await onUpsertGoal(');
  });
  it('WIN-12 separates and localizes backup catalog metadata',()=>{
    const source=read('src/components/DesktopBackupPanel.tsx');
    expect(source).toContain('className="desktop-backup-entry-copy"');
    expect(source).toContain('Αναθεώρηση {item.revision}');
    expect(source).not.toContain('Revision {item.revision}');
  });
});

describe('remaining installed Windows presentation contracts',()=>{
  it('WIN-02 uses one date-range control surface',()=>{
    const css=read('src/styles/transactions-approved.css');
    expect(css).toContain('border:1px solid var(--control-border);background:var(--control-bg);');
    expect(css).toContain('.transactions-approved-date .owned-input{min-width:0;width:100%;border:0;background:transparent!important');
  });
  it('WIN-05 inherits semantic label and default control styling',()=>{
    expect(read('src/styles/cards-v15-presentation.css')).toContain('.modal-field label{font-size:var(--ux-dense-label-size);font-weight:800;color:var(--ink-2)}');
    expect(read('src/components/CardCreateDialog.css')).toContain('font-weight:800;color:var(--ink-2)');
  });
  it('WIN-06 constrains the dialog grid and shortcut slot',()=>{
    const css=read('src/styles/command-palette-contextual-entry.css');
    expect(css).toContain('grid-template-columns:minmax(0,1fr);grid-template-rows:');
    expect(css).toContain('.command-palette>.command-searchbox{box-sizing:border-box;width:auto;min-width:0;');
    expect(css).toContain('.command-searchbox .app-input-shell-trailing{margin-right:0}');
  });
  it('WIN-07 retains accessible full Greek status text',()=>{
    expect(read('src/components/PlanningApprovedDesktop.tsx')).toContain('<span>{lifecycleLabel(item,asOf)}</span>');
    expect(read('src/styles/planning-approved-target.css')).toContain('.planning-status-pill>span{overflow-wrap:normal}');
    expect(read('src/pages/AttentionPage.tsx')).toContain("'scheduled'?'Σε πρόγραμμα':");
  });
  it('WIN-08 removes the legacy bilateral mark shadow',()=>{
    expect(read('src/styles/finance-icons-account-marks.css')).not.toContain('-4px -4px 10px rgba(255,255,255,.9)');
  });
  it('WIN-09 gives each rule control a full section width',()=>{
    expect(read('src/components/TransactionRulesWorkspace.css')).toContain('.rules-builder-fields{display:grid;grid-template-columns:minmax(0,1fr);');
    expect(read('src/components/AppSelectInput.tsx')).toContain('className="owned-select-wrapped-label app-control" aria-hidden="true"');
    expect(read('src/components/TransactionRulesWorkspace.tsx')).toContain('<AppSelectInput wrapSelectedLabel');
    expect(read('scripts/settings-rules-modal-qa.mjs')).toContain('WIN-09 full selected values');
  });
});

describe('owner-approved audit runtime contracts',()=>{
  it('holds an optimistic Savings row until the QA receipt resolves and exercises Undo/Redo',()=>{
    expect(read('src/qa.tsx')).toContain("params.get('savings-goal-optimistic-pending')==='1'");
    expect(read('scripts/savings-remediation-qa.mjs')).toContain('WIN-11 optimistic row and held receipt');
    expect(read('scripts/savings-remediation-qa.mjs')).toContain('goal Undo preserves shared real savings balance');
    expect(read('scripts/savings-remediation-qa.mjs')).toContain('goal Redo preserves shared real savings balance');
  });
  it('locks scoped deliberate Lending disclosure without altering the privacy preference',()=>{
    expect(read('scripts/lending-remediation-qa.mjs')).toContain('WIN-04 masked before deliberate action');
    expect(read('scripts/lending-remediation-qa.mjs')).toContain('WIN-04 only dialog reveals identity and amount');
    expect(read('scripts/lending-remediation-qa.mjs')).toContain('WIN-04 underlying page still masked');
  });
});
