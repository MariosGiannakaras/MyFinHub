import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const debit=readFileSync(new URL('../src/components/InteractivePaymentCard.tsx',import.meta.url),'utf8');
const debitCss=readFileSync(new URL('../src/components/InteractivePaymentCard.css',import.meta.url),'utf8');
const credit=readFileSync(new URL('../src/components/CanonicalCreditCardStack.tsx',import.meta.url),'utf8');

describe('card archive exit-motion regression #570',()=>{
  it('uses the existing roving keyboard contract for design radios and reveals the focused modal item',()=>{
    const editor=readFileSync(new URL('../src/components/CardCreateDialog.tsx',import.meta.url),'utf8');
    const modal=readFileSync(new URL('../src/hooks/useModalFocus.ts',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../scripts/cards-remediation-qa.mjs',import.meta.url),'utf8');
    expect(editor).toContain('rovingTabDestination(key,index,buttons.length)');
    expect(editor).toContain('tabIndex={item===designTabStop?0:-1}');
    expect(modal).toContain('items[nextIndex].focus();');
    expect(editor).toContain('className="card-create-body"');
    expect(qa).toContain('card editor has a distinct scroll body without overlapping actions');
    expect(qa).toContain('card design Tab enters visible first unselected radio');
    expect(qa).toContain('card design End selects and reveals final radio');
    expect(qa).toContain('card design Shift-Tab restores selected visible radio');
  });
  it('keeps the editor preview static while preserving meaningful archive motion',()=>{
    const css=readFileSync(new URL('../src/styles/cards-v15-presentation.css',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../scripts/cards-remediation-qa.mjs',import.meta.url),'utf8');
    expect(css).not.toContain('previewFloat');
    expect(qa).toContain('card preview does not move continuously while editing');
  });
  it('animates debit/prepaid only after confirmed slide or keyboard activation and before the reversible archive callback',()=>{
    expect(debit).toContain('async function playArchiveShred(card:HTMLElement)');
    expect(debit).toContain('if(cardRef.current)await playArchiveShred(cardRef.current);');
    const commit=debit.slice(debit.indexOf('  const commitArchive=async()=>'),debit.indexOf('  const pointerMove='));
    expect(commit.indexOf('await playArchiveShred')).toBeLessThan(commit.indexOf('await onArchive(card)'));
    expect(commit).toContain('if(!onArchive||archiveDisabled||archivingRef.current)return;');
    expect(commit).toContain('archivingRef.current=false');
    expect(commit).toContain('catch{');
    expect(debit).toContain('const committed=deleteProgressRef.current>=.92');
    expect(debit).toContain('event.currentTarget.setPointerCapture(pointerId)');
    expect(debit).toContain('archivePointerIdRef.current=pointerId');
    expect(debit).toContain('archivePointerIdRef.current!==pointerId');
    expect(debit).toContain('onPointerDown={startArchiveDrag}');
    expect(debit).toContain("window.addEventListener('pointermove',onMove,true)");
    expect(debit).toContain("window.addEventListener('mousemove',onMouseMove,true)");
    expect(debit).toContain('archiveDragCleanupRef.current?.()');
    expect(debit).toContain("event.target.closest('.r-card-archive-keyboard')");
    expect(debit).toContain('track.releasePointerCapture(pointerId)');
    expect(debit).toContain('deleteProgressRef.current=progress');
    expect(debit).toContain('setArchiveProgress(0)');
    expect(debit).not.toContain('if(deleteProgress>=.92)');
    expect(debit).toContain('if(e.detail===0)void commitArchive()');
  });

  it('uses nine hidden decorative card slices, cleans them up and never duplicates revealed secrets',()=>{
    expect(debit).toContain('index<9');
    expect(debit).toContain("layer.setAttribute('aria-hidden','true')");
    expect(debit).toContain("snapshot.querySelector('.delete-confirm')?.remove()");
    expect(debit).toContain("snapshot.querySelectorAll('button').forEach(button=>button.remove())");
    expect(debit).toContain("snapshot.querySelectorAll('.card-number,.card-field-value')");
    expect(debit).toContain('await Promise.all(animations.map(animation=>animation.finished))');
    expect(debit).toContain('layer.remove()');
    expect(debitCss).toContain('.prototype-card-slot .r-card-archive-shred');
    expect(debitCss).toContain('pointer-events:none');
  });

  it('requires durable archive and restore receipts without changing irreversible deletion',()=>{
    const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
    const qa=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
    expect(app).toContain('upsertCardDurably(archiveCardRecord(card))');
    expect(qa).toContain('upsertCardDurably(archiveCardRecord(card))');
    for(const page of ['CardsPage','CreditCardPage']){
      const source=readFileSync(new URL(`../src/pages/${page}.tsx`,import.meta.url),'utf8');
      expect(source).toContain('onArchiveCard:(card:PaymentCard)=>Promise<void>');
      expect(source).toContain('await onArchiveCard(');
      expect(source).toContain('await onUpsertCardDurably(');
      expect(source).toContain('Η αρχειοθέτηση δεν επιβεβαιώθηκε.');
      expect(source).toContain('Η επαναφορά δεν επιβεβαιώθηκε.');
    }
    expect(credit).toContain('finally{swiping=false}if(!effectActive)return;');
    expect(credit).toContain('maskDecoration(ghostNode)');
    expect(credit).toContain('maskDecoration(clone)');
    expect(credit).toContain("node.setAttribute('aria-hidden','true');node.inert=true");
    expect(credit).toContain("field.textContent='••••'");
  });

  it('makes archive confirmation keyboard reachable and isolates covered card controls',()=>{
    expect(debit).toContain('inert={deleteOpen}');
    expect(debit).toContain('const cancelArchive=');
    expect(debit).toContain("event.key==='Escape'&&!busy");
    expect(credit).toContain('inert aria-hidden="true"');
    expect(credit).toContain('stackIndex===0&&revealedRef.current.has(card.id)');
    expect(credit).toContain('if(id!==orderRef.current[0])revealedRef.current.delete(id)');
    expect(credit).toContain("node.inert=true");
    expect(credit).toContain("node.inert=false");
    expect(credit).toContain("armed.querySelector<HTMLButtonElement>('.delete-btn')?.focus");
    expect(credit).toContain("document.documentElement.dataset.motion==='reduced'");
  });

  it('retains same-card action focus after imperative DOM replacement without focusing covered cards',()=>{
    const render=credit.slice(credit.indexOf('    function render(){'),credit.indexOf('    renderRef.current=render;'));
    expect(render.indexOf('const focused=document.activeElement')).toBeLessThan(render.indexOf('stage.innerHTML='));
    expect(render).toContain('focusedId===activeId&&document.activeElement===document.body');
    expect(render).toContain('`.stack-card.top .${action}`');
    expect(render).toContain("button.dataset.field===field");
    expect(render).toContain('(replacement??stage).focus({preventScroll:true})');
  });

  it('cancels replaced confirmation DOM and guards archive mutations until a durable receipt',()=>{
    expect(credit).toContain("if(deleteMode){deleteMode=false;stage.classList.remove('delete-mode')}");
    expect(credit).toContain('if(swiping||!cardEl?.isConnected||orderRef.current[0]!==id)return');
    for(const page of ['CardsPage','CreditCardPage']){
      const source=readFileSync(new URL(`../src/pages/${page}.tsx`,import.meta.url),'utf8');
      expect(source).toContain('const archiveMutation=useRef(false)');
      expect(source).toContain('if(archiveMutation.current)return');
      expect(source).toContain('archiveMutation.current=true;setRestoring(true)');
      expect(source).toContain('archiveMutation.current=false;setRestoring(false)');
      expect(source).toContain('Ο καθαρισμός των ασφαλών στοιχείων δεν ξεκίνησε');
    }
    const page=readFileSync(new URL('../src/pages/CreditCardPage.tsx',import.meta.url),'utf8');
    expect(page).toContain('<FormError id="credit-archive-error">{archiveError}</FormError>');
  });

  it('settles archive focus against committed card identity and enabled archive controls',()=>{
    const cards=readFileSync(new URL('../src/pages/CardsPage.tsx',import.meta.url),'utf8');
    const creditPage=readFileSync(new URL('../src/pages/CreditCardPage.tsx',import.meta.url),'utf8');
    expect(cards).toContain('if(activeCards.some(item=>item.id===card.id)!==restored)return');
    expect(cards).toContain('if(!cardFocus||restoring||deleteBusy||deleteTarget)return');
    expect(creditPage).toContain('if(restoredId&&!activeCredit.some(item=>item.id===restoredId))return');
    expect(creditPage).toContain('if(deletedId&&archivedCredit.some(item=>item.id===deletedId))return');
    expect(creditPage).toContain("'.close-picker:not([disabled])'");
  });

  it('retains OS/app reduced-motion paths and the existing credit-card shred without altering finance deletion',()=>{
    expect(debit).toContain("window.matchMedia('(prefers-reduced-motion: reduce)').matches");
    expect(debit).toContain("document.documentElement.dataset.motion==='reduced'");
    expect(debitCss).toContain('@media(prefers-reduced-motion:reduce)');
    expect(credit).toContain("layer.className='shred-layer'");
    expect(credit).toContain('await archiveRef.current(card.source)');
    expect(debit).not.toContain('onDeleteCard');
  });
});
