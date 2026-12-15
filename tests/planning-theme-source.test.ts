import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css=readFileSync(new URL('../src/styles/planning-approved-target.css',import.meta.url),'utf8');

describe('Planning desktop theme surfaces',()=>{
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
