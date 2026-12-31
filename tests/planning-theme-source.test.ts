import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css=readFileSync(new URL('../src/styles/planning-approved-target.css',import.meta.url),'utf8');

describe('Planning theme surfaces',()=>{
  it('uses the existing semantic theme and readable scheduled names in responsive Planning',()=>{
    const responsive=readFileSync(new URL('../src/styles/planning-forecast-workspace.css',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../scripts/planning-forecast-qa.mjs',import.meta.url),'utf8');
    expect(responsive).toContain('.scheduled-title b{min-width:0;overflow-wrap:anywhere}');
    expect(responsive).toContain('@media(max-width:1099px){.scheduled-row{grid-template-columns:minmax(0,1fr) auto;gap:10px}.scheduled-actions{grid-column:1/-1');
    expect(responsive).toContain('background:var(--neutral-bg);color:var(--finance-neutral)}.scheduled-status.due{background:var(--error-bg);color:var(--error)}');
    expect(responsive).toContain('.scheduled-status.completed{background:var(--success-bg);color:var(--success)}');
    expect(responsive).toContain('.forecast-account.warning>span{color:var(--warning)}.forecast-account.danger>span{color:var(--error)}');
    expect(qa).toContain('responsive Planning scheduled names are complete and actions contained');
    expect(qa).toContain('responsive Planning scheduled and forecast status text contrast >=4.5:1');
    expect(responsive).toContain('.forecast-movement-list>div>strong{flex:none;white-space:nowrap}');
    expect(responsive).not.toContain('.scheduled-actions>button:not(.save-button),.scheduled-actions .app-tooltip>button{width:44px;height:44px;min-width:44px;min-height:44px}');
    expect(responsive).toContain('.scheduled-actions>button:not(.save-button),.scheduled-actions .app-tooltip>button{width:44px;height:44px;min-width:44px;min-height:44px;padding:0}');
    expect(qa).toContain('responsive Planning keeps forecast amount and currency together');
    expect(qa).toContain('for(const revealed of [true,false])');
  });
  it('uses semantic surfaces for scheduled and forecast content',()=>{
    expect(css).toContain(':is(.planning-approved-desktop,.planning-wide-main)>.panel{border:1px solid var(--border-subtle);background:var(--surface)');
    expect(css).toContain('background:var(--surface-inset)');
    expect(css).toContain('background:var(--surface-2)');
    expect(css).toContain('background:var(--control-bg)');
    expect(css).toContain('background:var(--info-bg)');
    expect(css).toMatch(/\.planning-row-menu>div\{[^}]*background:var\(--surface-elevated,var\(--surface\)\)/);
    expect(css).not.toMatch(/rgba\(251,253,255|rgba\(244,248,253|rgba\(255,255,255,\.35\)|rgba\(252,254,255|#fbfdff|#eef4fb/);
  });

  it('keeps the approved forecast controls contained at the 1100px desktop transition',()=>{
    expect(css).toContain('@media (min-width:1100px) and (max-width:1199px)');
    expect(css).toContain('.planning-forecast-summary{grid-template-columns:repeat(3,minmax(0,1fr));padding-inline:12px 10px}');
    expect(css).toContain('.planning-forecast-intro{grid-column:1/-1;');
    expect(css).toContain('.planning-detail-toggle{grid-column:1/-1;min-width:0;margin-left:3px;padding-inline:7px;white-space:normal');
  });

});
