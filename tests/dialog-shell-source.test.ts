import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),'utf8');
const shell=read('src/components/DialogShell.tsx');
const focus=read('src/hooks/useModalFocus.ts');
const confirm=read('src/components/ConfirmDialog.tsx');
const money=read('src/components/MoneyEditDialog.tsx');
const quickAdd=read('src/components/QuickAdd.tsx');
const legacy=read('src/components/LegacyTransactionEditor.tsx');
const contextual=read('src/components/ContextualQuickAdd.tsx');

describe('DialogShell source contract',()=>{
  it('owns shared modal focus, aria, dismissal and motion infrastructure',()=>{
    expect(shell).toContain("from 'framer-motion'");
    expect(shell).toContain('useReducedMotion');
    expect(shell).toContain("type DialogMotionMode='system'|'reduced'|'full'|'none'");
    expect(shell).not.toContain('export type DialogMotionMode');
    expect(shell).toContain('useModalFocus<HTMLElement>(open,preferredFocus,onRequestClose,focusActive)');
    expect(shell).toContain('focusActive=true');
    expect(shell).toContain('focusActive?:boolean');
    expect(shell).toContain('className="modal-backdrop"');
    expect(shell).toContain('onMouseDown={onRequestClose}');
    expect(shell).toContain('role={role}');
    expect(shell).toContain('aria-modal="true"');
    expect(shell).toContain('aria-labelledby={ariaLabelledBy}');
    expect(shell).toContain('aria-describedby={ariaDescribedBy}');
    expect(shell).toContain('aria-busy={busy||undefined}');
    expect(shell).toContain('tabIndex={-1}');
    expect(shell).toContain('onMouseDown={event=>event.stopPropagation()}');
    expect(shell).toContain("if(motionMode==='none')return open?<div className=\"modal-backdrop\"");
    expect(shell).toContain('const reduce=Boolean(systemReduced)');
    expect(shell).not.toContain("motionMode==='reduced'");
    expect(shell).toContain('transition={{duration:reduce?0:.18}}');
  });

  it('preserves the original opener focus and scroll boundary across nested confirmation (#649 I20.01)',()=>{
    expect(focus).toContain('const focusActiveRef = useRef(focusActive)');
    expect(focus).toContain('focusActiveRef.current = focusActive');
    expect(focus).toContain('if (!focusActiveRef.current || !isTopmostModal(root)) return;');
    expect(focus).toContain('const inOtherModal=');
    expect(focus).toContain("focused.closest('[aria-modal=\"true\"]')");
    expect(focus).toContain('requestAnimationFrame(()=>{');
    expect(focus).toContain('if(opener.current?.isConnected)opener.current.focus({ preventScroll: true })');
    expect(focus).toContain('const hasDestination=');
    expect(focus).toContain('const unlocked=releaseScrollLock()');
    expect(focus).toContain("if(unlocked)window.scrollTo({ ...unlocked, behavior: 'auto' })");
    const scrollLock=read('src/lib/modalScrollLock.ts');
    expect(scrollLock).toContain('if(--held.holders!==0||active!==held)return null');
    expect(scrollLock).toContain('html.style.overscrollBehavior=held.overscroll');
  });

  it('excludes unavailable controls from shared modal keyboard traversal and checks the real nested portal',()=>{
    expect(focus).toContain("!element.matches(':disabled')");
    expect(focus).toContain("!element.closest('[inert], [aria-hidden=\"true\"]')");
    expect(focus).toContain("getComputedStyle(element).visibility==='visible'");
    const rendered=read('scripts/keyboard-semantic-accessibility-qa.mjs');
    expect(rendered).toContain('modal Tab skips inert, disabled-fieldset, hidden and aria-hidden controls');
    expect(rendered).toContain('modal Shift+Tab skips unavailable controls in reverse');
    expect(rendered).toContain('nested date portal owns Tab');
    expect(rendered).toContain('nested date Escape restores parent date control');
    expect(rendered).toContain('nested date Escape retains parent scroll lock');
  });

  it('isolates only the active modal and preserves pre-existing inert plus explicit route handoff',()=>{
    expect(focus).toContain('modalRoots.has(element)');
    expect(focus).toContain('for(const element of ownedInert)');
    expect(focus).toContain('if(!element.inert){element.inert=true;ownedInert.add(element)}');
    expect(focus).toContain('isolationObserver.observe(document.body,{childList:true,subtree:true})');
    expect(focus).toContain('releaseModalBackground(root);');
    expect(read('src/components/CommandPalette.tsx')).toContain('releaseModalBackground(modalRef.current);onExecute(row)');
    const rendered=read('scripts/keyboard-semantic-accessibility-qa.mjs');
    for(const assertion of ['native inert blocks programmatic focus','late background cannot receive programmatic focus','nested body portal makes parent dialog inert','nested close reactivates only parent dialog','final close restores owned inert only and preserves pre-existing inert','Command Palette background is inert','inline mobile More background is inert'])expect(rendered).toContain(assertion);
    expect(read('scripts/command-palette-qa.mjs')).toContain('budget command retains keyboard focus after palette dismissal');
  });

  it('keeps product semantics outside the shell while allowing data metadata only',()=>{
    expect(shell).toContain('dataAttributes?:DialogDataAttributes');
    expect(shell).toContain('{...dataAttributes}');
    expect(shell).toContain("['quick-modal',className,'surface-raised'].filter(Boolean).join(' ')");
    expect(shell).not.toContain("from './Button'");
    expect(shell).not.toContain("from './IconButton'");
    expect(shell).not.toContain("from './MoneyInput'");
    expect(shell).not.toContain('destructive');
  });

  it('keeps ConfirmDialog and MoneyEditDialog on the shared shell without changing their product semantics',()=>{
    for(const source of [confirm,money]){
      expect(source).toContain("from './DialogShell'");
      expect(source).toContain('<DialogShell');
      expect(source).not.toContain("from 'framer-motion'");
      expect(source).not.toContain('useModalFocus');
      expect(source).toContain('motionMode={motionMode}');
      expect(source).toContain('busy={busy}');
      expect(source).toContain('onRequestClose={cancel}');
    }
    expect(confirm).toContain('role="alertdialog"');
    expect(confirm).toContain('ariaLabelledBy={titleId}');
    expect(confirm).toContain('ariaDescribedBy={error?');
    expect(confirm).toContain('${descriptionId} ${errorId}');
    expect(confirm).toContain("dataAttributes={{'data-tone':tone,'data-has-details':details?true:undefined}}");
    expect(confirm).toContain('error?:string');
    expect(confirm).toContain('<FormError id={errorId}>{error}</FormError>');
    expect(confirm).toContain('ariaDescribedBy={error?');
    expect(confirm).toContain('busy={busy}');
    expect(money).toContain('role="dialog"');
    expect(money).toContain('ariaLabelledBy={titleId}');
    expect(money).toContain('ariaDescribedBy={describedBy}');
    expect(money).toContain('<MoneyInput');
  });

  it('adopts QuickAdd while preserving its nested discard focus boundary',()=>{
    expect(quickAdd).toContain("from './DialogShell'");
    expect(quickAdd).toContain('<DialogShell open={open}');
    expect(quickAdd).toContain('ariaLabelledBy="quick-add-title"');
    expect(quickAdd).toContain('ariaDescribedBy="quick-add-description"');
    expect(quickAdd).toContain("preferredFocus='[data-autofocus=\"true\"]'");
    expect(quickAdd).toContain('focusActive={!discardOpen&&!externalConfirmationOpen}');
    expect(quickAdd).toContain('onRequestClose={requestClose}');
    expect(quickAdd).not.toContain("from 'framer-motion'");
    expect(quickAdd).not.toContain('useModalFocus');
    expect(quickAdd).not.toContain('aria-modal="true"');
  });

  it('adopts the static legacy transaction editor without introducing motion',()=>{
    expect(legacy).toContain("from './DialogShell'");
    expect(legacy).toContain('<DialogShell');
    expect(legacy).toContain('open={true}');
    expect(legacy).toContain('className="legacy-transaction-editor"');
    expect(legacy).toContain('ariaLabelledBy="legacy-editor-title"');
    expect(legacy).toContain('motionMode="none"');
    expect(legacy).toContain("preferredFocus='[data-autofocus=\"true\"]'");
    expect(legacy).toContain('onRequestClose={()=>{if(!saving)onClose()}}');
    expect(legacy).toContain('busy={saving}');
    expect(legacy).toContain('inert={saving}');
    expect(legacy).not.toContain('useModalFocus');
    expect(legacy).not.toContain('aria-modal="true"');
    expect(legacy).not.toContain("from 'framer-motion'");
  });

  it('adopts the static contextual quick action shell without changing the generic QuickAdd path',()=>{
    expect(contextual).toContain("from './DialogShell'");
    expect(contextual).toContain('<DialogShell');
    expect(contextual).toContain('open={true}');
    expect(contextual).toContain('className="contextual-quick-modal"');
    expect(contextual).toContain('ariaLabelledBy="context-quick-title"');
    expect(contextual).toContain("ariaDescribedBy={visibleError?'context-quick-error':'context-quick-description'}");
    expect(contextual).toContain('motionMode="none"');
    expect(contextual).toContain("preferredFocus='[data-autofocus=\"true\"]'");
    expect(contextual).toContain('onRequestClose={requestClose}');
    expect(contextual).toContain('focusActive={!discardOpen}');
    expect(contextual).toContain('<ConfirmDialog open={discardOpen}');
    expect(contextual).toContain('busy={saving}');
    expect(contextual).toContain('inert={saving}');
    expect(contextual).not.toContain('useModalFocus');
    expect(contextual).not.toContain('aria-modal="true"');
    expect(contextual).not.toContain("from 'framer-motion'");
    expect(contextual).toContain("if(context.mode==='generic')return <ReceiptAwareQuickAdd");
    expect(contextual).toContain('motionMode={motionMode}');
  });
});
