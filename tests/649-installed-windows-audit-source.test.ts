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
