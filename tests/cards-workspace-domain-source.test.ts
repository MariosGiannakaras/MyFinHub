import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/CardsPage.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/styles/cards-v15-presentation.css',import.meta.url),'utf8');

describe('Cards workspace domain and navigation contracts',()=>{
  it('separates provider choices from visible card-bank columns and makes Add card the primary CTA',()=>{
    expect(page).toContain('const workspaceBanks=useMemo(()=>cardWorkspaceBanks(data,providerCatalog.providers)');
    expect(page).toContain('<small>Τράπεζες με κάρτα</small><strong>{representedBankCount}</strong>');
    expect(page).toContain('variant="secondary"');
    expect(page).toContain('variant="primary" onClick={()=>openCardCreate()}><Plus/> Προσθήκη κάρτας');
    expect(page).toContain('banks={cardBank?[cardBank]:banks}');
    expect(page).toContain('visibleWorkspaceBanks.map(bank=>');
    expect(page).toContain('const visibleWorkspaceBanks=useMemo(()=>');
    expect(page).toContain('detailsIsNew&&detailsCard');
  });

  it('does not force the legacy 1590px provider-registry strip at standard desktop width',()=>{
    expect(css).not.toContain('min-width:1590px');
    expect(css).toContain('grid-template-columns:repeat(var(--bank-count,1),minmax(310px,360px))');
    expect(css).toContain('width:max-content;min-width:100%');
    expect(css).toContain('.cards-workspace-scroll-hint');
  });

  it('keeps the payment card visually primary while preserving all utility actions',()=>{
    const component=readFileSync(new URL('../src/components/InteractivePaymentCard.tsx',import.meta.url),'utf8');
    const componentCss=readFileSync(new URL('../src/components/InteractivePaymentCard.css',import.meta.url),'utf8');
    expect(component).toContain('card-icon-btn card-icon-reveal');
    expect(component.match(/card-icon-btn card-icon-management/g)?.length).toBe(2);
    expect(component).toContain('onEditDetails||onEditCard');
    expect(component).not.toContain('KeyRound');
    expect(componentCss).toContain('.card-icon-btn.card-icon-reveal,');
    expect(componentCss).toContain('.card-icon-btn.card-icon-management{background:transparent;box-shadow:none;opacity:.96}');
    expect(componentCss).toContain('stroke-width:2.4;');
    expect(componentCss).not.toContain('card-icon-btn.card-icon-reveal{background:rgba');
    const renderedQa=readFileSync(new URL('../scripts/cards-remediation-qa.mjs',import.meta.url),'utf8');
    expect(renderedQa).toContain('card icon controls retain the owner-approved uniform unboxed visual hierarchy');
    expect(renderedQa).toContain('current.toolbarIcons.every(icon=>icon.bg');
    expect(renderedQa).not.toContain('current.revealBg!==current.managementBg');
    const creditHost=readFileSync(new URL('../src/styles/canonical-credit-card-host.css',import.meta.url),'utf8');
    expect(creditHost).not.toContain('#myfinhub-card-stack .prototype-payment-card .card-icon-btn::before');
    expect(componentCss).toContain('.prototype-payment-card .card-toolbar .card-icon-btn::before{content:none;display:none;}');
    expect(renderedQa).toContain('cards-remediation-mobile-unboxed-');
    expect(renderedQa).toContain("icon.pseudoDisplay==='none'");
    expect(renderedQa).toContain("Math.abs(icon.cssWidth-40)<=.1");
    expect(renderedQa).toContain('icon.width>=40&&icon.width<=44');
    expect(renderedQa).toContain('for(const width of [320,375,412])');
    expect(componentCss).toContain('grid-template-columns:repeat(3,40px);gap:2px');
    expect(componentCss).not.toContain('grid-template-columns:repeat(2,40px)');
    expect(componentCss).toContain('max-width:min(112px,100%)');
    expect(componentCss).toContain('min-width:40px;margin:0;border-radius:10px');
    expect(renderedQa).toContain('three management targets share one row without clipping the provider artwork');
    expect(componentCss).toContain('font-size:var(--ux-dense-label-size);line-height:1;text-transform:uppercase');
    expect(componentCss).not.toContain('font-size:.50rem');
  });

  it('flattens bank shells and constrains recent-transaction scan width with semantic theme colors',()=>{
    const surrounding=readFileSync(new URL('../src/styles/cards-approved-surrounding.css',import.meta.url),'utf8');
    expect(css).toContain('.bank-column{min-width:0;border-radius:17px;padding:12px;background:var(--surface-2);border:1px solid var(--border-subtle);box-shadow:var(--shadow-flat)}');
    expect(css).toContain('color:var(--text-secondary)');
    expect(css).toContain('.bank-empty{min-height:86px;border:1px dashed var(--border-subtle)');
    expect(surrounding).toContain('width:min(100%,1120px);margin-inline:auto');
    expect(surrounding).toContain('font-size:var(--ux-dense-data-size)');
  });
});
