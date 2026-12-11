import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
const read=(path:string)=>readFileSync(path,'utf8');
describe('shared disabled actions and native choice controls',()=>{
  it('keeps disabled styling in the shared owner and only enabled accents in the theme',()=>{
    const css=read('src/styles/app-controls.css'),theme=read('src/lib/theme.ts'),auth=read('src/styles/auth-session-shell.css');
    expect(theme).not.toContain('.save-button:disabled{');
    expect(theme).toContain('.save-button:not(:disabled){background:var(--accent-gradient)');
    expect(theme).toContain('.save-button.destructive-action:not(:disabled)');
    expect(css).toContain('.save-button:disabled{background:var(--surface-inset)!important;color:var(--text-secondary)!important');
    expect(css).toContain('.save-button:disabled[aria-busy=true]{cursor:wait}');
    expect(auth).not.toContain('.login-submit:disabled{');
    expect(auth).not.toContain('.login-submit-label{display:inline-block;color:#fff');
  });
  it('uses the same full label target for the native Quick Entry and budget choice',()=>{
    const css=read('src/styles/app-controls.css');
    expect(css).toContain('label.app-checkbox-choice,.form-grid label.app-checkbox-choice');
    expect(css).toContain('min-height:40px;min-width:0');
    expect(css).toContain('.app-checkbox-choice>input[type=checkbox]');
    expect(read('src/components/QuickAdd.tsx')).toContain('className="app-checkbox-choice multi-funding-choice"');
    expect(read('src/components/BudgetRuleSettings.tsx')).toContain('className="app-checkbox-choice budget-carryover-toggle"');
    expect(read('src/styles/quick-entry-modal-base.css')).not.toContain('.multi-funding-choice input{');
  });
});
