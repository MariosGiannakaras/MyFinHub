import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const page=readFileSync(new URL('../src/pages/CreditCardPage.tsx',import.meta.url),'utf8');
const stack=readFileSync(new URL('../src/components/CanonicalCreditCardStack.tsx',import.meta.url),'utf8');
const stackOne=readFileSync(new URL('../src/styles/canonical-credit-card-stack-1.css',import.meta.url),'utf8');
const stackTwo=readFileSync(new URL('../src/styles/canonical-credit-card-stack-2.css',import.meta.url),'utf8');
const stackThree=readFileSync(new URL('../src/styles/canonical-credit-card-stack-3.css',import.meta.url),'utf8');
const host=readFileSync(new URL('../src/styles/credit-approved-target.css',import.meta.url),'utf8');

describe('Credit post-v1.4 remediation contracts',()=>{
  it('keeps Credit scoped to the selected identity and Reports to all credit cards (#649 I08.01)',()=>{
    const reports=readFileSync(new URL('../src/lib/reports.ts',import.meta.url),'utf8');
    for(const token of [
      'const card=activeCredit.find(item=>item.id===selectedCardId)??activeCredit[0]',
      'const debt=card?creditDebtForCard(data,card.id,asOf):0;',
      'const limit=card?creditLimitForCard(data,card):0;',
      'const available=Math.max(0,limit-debt);','creditEventsForCard(data,card.id)'
    ])expect(page).toContain(token);
    for(const token of [
      'creditCards(data,{includeArchived:true}).map(card=>',
      'const debt=creditDebtForCard(data,card.id,asOf);const limit=card.active===false?0:creditLimitForCard(data,card);',
      'const debt=cards.reduce((sum,card)=>sum+card.debt,0);',
      'const limit=active.reduce((sum,card)=>sum+card.limit,0);'
    ])expect(reports).toContain(token);
  });

  it('validates direct purchase and credit limit money using the canonical lexical cent parser',()=>{
    expect(page).toContain('const numeric=parseMoneyInputAmount(amount);if(numeric===null||numeric<=0)');
    expect(page).toContain('const numeric=parseMoneyInputAmount(limitText);if(numeric===null||numeric<0)');
  });

  it('keeps one canonical stack navigation model and populated create reachability',()=>{
    expect(page).toContain('<Plus/> Προσθήκη πιστωτικής');
    expect(page).toContain('aria-label={`Αρχείο καρτών, ${archivedCredit.length}`}');
    expect(page).not.toContain('CardDeckMode');
    expect(page).not.toContain('credit-card-view-controls');
    expect(page).not.toContain('credit-card-horizontal-nav');
    expect(page).not.toContain('Προηγούμενη πιστωτική κάρτα');
  });

  it('keeps management editing on the active physical card using existing dialogs',()=>{
    expect(page).toContain('onEditCard={openCardProfile}');
    expect(page).toContain('onEditDetails={openCardDetails}');
    expect(page).toContain('initialCard={profileCard} kindLock="credit"');
    expect(page).toContain('inline open card={detailsCard} bank={detailsBank} creditFace={face}');
    expect(page).not.toContain('<CardDetailsDialog open={Boolean(detailsCard)}');
    expect(stack).toContain("const management=stackIndex===0?");
    expect(stack).toContain('editCardRef.current?.(card.source)');
    expect(stack).toContain('editDetailsRef.current?.(card.source)');
  });

  it('treats one active card as a stable card rather than a simulated stack',()=>{
    expect(stack).toContain('if(orderRef.current.length<2||deleteMode||swiping');
    expect(stack).toContain("stage.classList.toggle('single-card',orderedCards.length===1)");
    expect(stack).toContain("dots.innerHTML=cardsRef.current.length>1?");
    expect(stack).toContain("multiCard?'multi-card-mode':'single-card-mode'");
    expect(stackOne).toContain('#myfinhub-card-stack.single-card-mode .stack-stage');
    expect(stackOne).toContain('touch-action:pan-y');
    expect(stackOne).toContain('#myfinhub-card-stack .stack-stage.dragging .stack-card');
    expect(stackOne).toContain('transition:none');
  });

  it('lets accessible pagination select the existing deck without a second host navigator',()=>{
    const qa=readFileSync(new URL('../scripts/credit-stack-remediation-qa.mjs',import.meta.url),'utf8');
    expect(stack).toContain('data-dot-id=');
    expect(stack).toContain('aria-current=');
    expect(stack).toContain('dots.addEventListener(\'click\',dotClick)');
    expect(stack).toContain('dots.removeEventListener(\'click\',dotClick)');
    expect(stack).toContain('if(swiping||drag||deleteMode||orderRef.current[0]===id||!currentCard(id))return');
    expect(stack).toContain('if(focusedDot)(activeDot??stage).focus({preventScroll:true})');
    expect(stackTwo).toContain('min-width:24px');
    expect(stackTwo).toContain('.dot:focus-visible');
    expect(qa).toContain('clicked indicator selects its card and retains focus');
    expect(qa).toContain('indicator Home selects the first card with one Tab stop');
  });

  it('contains pagination and exposes drag discovery without restoring host navigation',()=>{
    // Dot pagination must scroll its own horizontal rail without moving the document.
    expect(stack).toContain('dots.scrollTo({left,behavior:');
    expect(stack).toContain('dots.scrollWidth<=dots.clientWidth+1');
    expect(stack).not.toContain('activeDot.scrollIntoView');
    expect(stack).toContain('Σύρε κάθετα για αλλαγή κάρτας');
    expect(stackTwo).toContain('width:min(100%,280px)');
    expect(stackTwo).toContain('overflow-x:auto');
    expect(stackTwo).toContain('flex:0 0 24px');
    expect(stackTwo).toContain('.stack-drag-hint');
  });

  it('keeps Credit finance panels in stable order even when the selected card has no transactions',()=>{
    const page=readFileSync(new URL('../src/pages/CreditCardPage.tsx',import.meta.url),'utf8');
    const css=readFileSync(new URL('../src/styles/credit-approved-target.css',import.meta.url),'utf8');
    expect(page).toContain('data-credit-purchases');
    expect(page).toContain('data-credit-repayments');
    expect(css).toContain('@media (min-width:681px)');
    expect(css).toContain('@container(max-width:779px)');
    expect(css).not.toContain('min-height:430px');
    const ordered=['data-credit-purchases>','data-credit-repayments>','className="credit-context"','data-credit-statements aria-labelledby','data-credit-rates aria-labelledby'].map(marker=>page.indexOf(marker));
    expect(ordered.every((index,i)=>index>=0&&(i===0||index>ordered[i-1]))).toBe(true);
    expect(page).toContain('card&&statementConfig?<Button type="button" variant="secondary" onClick={openStatementSetup}');
    // Match the declaration name, not the suffix of border/border-radius.
    const visualOrder=/(?:^|[;{])\s*order\s*:/m;
    expect(visualOrder.test('.panel{border:1px solid;order: 2}')).toBe(true);
    expect(visualOrder.test('.panel{border:1px solid;border-radius:12px}')).toBe(false);
    expect(css).not.toMatch(visualOrder);
  });

  it('regresses the owner-reported deck loss across two full physical drag cycles',()=>{
    const qa=readFileSync(new URL('../scripts/credit-stack-remediation-qa.mjs',import.meta.url),'utf8');
    expect(qa).toContain('for(let cycle=0;cycle<12;cycle++)');
    expect(qa).toContain('assert(actual.topId!==previous.topId');
    expect(qa).toContain('Math.abs(actual.pageScrollY-pageScrollOrigin)<=2');
    expect(qa).toContain('actual.purchasesPanelTop>=actual.stagePanelBottom-2');
    expect(qa).toContain('actual.repaymentsPanelTop>=actual.purchasesPanelTop');
    expect(qa).toContain('previous.topCenterVisible');
    expect(qa).toContain('credit-stack-cycle-');
    expect(qa).toContain('actual.count===6&&actual.dots===6&&actual.activeVisible');
    expect(qa).toContain('seenIds.size===6');
    expect(qa).toContain("shot('credit-stack-two-full-cycles')");
  });

  it('delegates drag from the stable stack stage rather than per-render top nodes',()=>{
    const stack=readFileSync(new URL('../src/components/CanonicalCreditCardStack.tsx',import.meta.url),'utf8');
    expect(stack).toContain("stage.addEventListener('pointerdown',startDrag)");
    expect(stack).toContain("stage.removeEventListener('pointerdown',startDrag)");
    expect(stack).not.toContain("top.addEventListener('pointerdown',startDrag)");
    expect(stack).not.toContain('activeDot.scrollIntoView');
    expect(stack).toContain('dots.scrollTo({left,behavior:');
  });

  it('does not ship obsolete physical-card action and inline editing selectors',()=>{
    const stackFour=readFileSync(new URL('../src/styles/canonical-credit-card-stack-4.css',import.meta.url),'utf8');
    const global=readFileSync(new URL('../src/styles/cards-v15-presentation.css',import.meta.url),'utf8');
    const editor=readFileSync(new URL('../src/components/CardDetailsDialog.tsx',import.meta.url),'utf8');
    const physical=readFileSync(new URL('../src/components/InteractivePaymentCard.tsx',import.meta.url),'utf8');
    for(const source of [stack,editor,physical,stackThree,stackFour,global])expect(source).not.toMatch(/\b(?:card-action|edit-number|edit-small)\b/);
    expect(editor).toContain('card-inline-value');
    expect(stack).toContain('class="card-toolbar"');
  });

  it('keeps real Greek nickname glyph clearance in both card face renderers',()=>{
    const debit=readFileSync(new URL('../src/components/InteractivePaymentCard.css',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../scripts/credit-stack-remediation-qa.mjs',import.meta.url),'utf8');
    expect(stackOne).toContain('line-height:1.4;\n  max-width:190px');
    expect(debit).toContain('letter-spacing:.035em;line-height:1.4;');
    expect(stackThree).not.toMatch(/\.card-nickname[^{}]*\{[^{}]*line-height:1;/);
    expect(qa).toContain('Greek nickname glyph ink fits the computed real font line box');
    expect(qa).toContain('actualBoundingBoxAscent');
  });

  it('bounds dynamic provider artwork and keeps the canonical card dominant',()=>{
    expect(stackThree).toContain('.provider-brand-img');
    expect(stackThree).toContain('max-width:112px');
    expect(stackThree).toContain('max-height:24px');
  });

  it('aligns the physical card, finance summary and activity tables in one wide-desktop reading axis',()=>{
    const qa=readFileSync(new URL('../scripts/theme-system-qa.mjs',import.meta.url),'utf8');
    expect(page).toContain('className="page-stack credit-card-redesign-page page-stack--focused"');
    expect(readFileSync(new URL('../src/styles/workspace-heading-metrics.css',import.meta.url),'utf8')).toContain('[data-skeleton-page=credit])>.skeleton-page-stack{width:min(100%,1500px);margin-inline:auto}');
    expect(qa).toContain('wide desktop Credit keeps card and finance summary in one bounded composition');
    expect(qa).toContain('stage.centerError<=2&&stage.sideBySide&&stage.contained');
  });

  it('flattens redundant desktop host surfaces and raises host-data readability',()=>{
    expect(host).toContain('background:transparent;box-shadow:none;display:grid;place-items:center');
    expect(host).toContain('border:0;border-left:1px solid var(--line);border-radius:0;background:transparent;box-shadow:none');
    expect(host).toContain('.semantic-table{font-size:var(--ux-dense-data-size)}');
    expect(host).toContain('.credit-card-stage>.credit-card-stage-stats{');
    expect(host).not.toContain('.credit-card-redesign-page>.credit-card-stage>.credit-card-stage-stats');
    expect(host).not.toContain('credit-card-view-controls');
    expect(host).not.toContain('#myfinhub-card-stack{width:');
    expect(stackOne).toContain('width:min(100%,620px)');
    expect(host).toContain('font-size:var(--ux-dense-label-size);color:var(--text-secondary)');
  });
});
