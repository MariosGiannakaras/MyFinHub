import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const selectSource=readFileSync(new URL('../src/components/AppSelectInput.tsx',import.meta.url),'utf8');
const dateSource=readFileSync(new URL('../src/components/AppDateInput.tsx',import.meta.url),'utf8');
const textSource=readFileSync(new URL('../src/components/AppTextInput.tsx',import.meta.url),'utf8');
const textareaSource=readFileSync(new URL('../src/components/AppTextarea.tsx',import.meta.url),'utf8');
const taxonomySource=readFileSync(new URL('../src/components/CategoryIconsWorkspace.tsx',import.meta.url),'utf8');
const cardCreateSource=readFileSync(new URL('../src/components/CardCreateDialog.tsx',import.meta.url),'utf8');
const accountSource=readFileSync(new URL('../src/components/AccountManagementSettings.tsx',import.meta.url),'utf8');
const modalFocusSource=readFileSync(new URL('../src/hooks/useModalFocus.ts',import.meta.url),'utf8');
const shortcutSource=readFileSync(new URL('../src/lib/shortcuts.ts',import.meta.url),'utf8');
const styles=readFileSync(new URL('../src/styles/owned-entry-popovers.css',import.meta.url),'utf8');
const sharedStyles=readFileSync(new URL('../src/styles/app-controls.css',import.meta.url),'utf8');
const integrationStyles=readFileSync(new URL('../src/styles/owned-input-density.css',import.meta.url),'utf8');
const taxonomyStyles=readFileSync(new URL('../src/styles/category-taxonomy-editor.css',import.meta.url),'utf8');
const settingsStyles=readFileSync(new URL('../src/pages/SettingsPage.css',import.meta.url),'utf8');
const accountStyles=readFileSync(new URL('../src/components/AccountManagementSettings.css',import.meta.url),'utf8');
function files(path:string):string[]{return readdirSync(path).flatMap(name=>{const full=join(path,name);return statSync(full).isDirectory()?files(full):/\.tsx$/.test(name)?[full]:[]})}

describe('app-owned entry controls',()=>{
  it('preflights the actual owned-controls browser suite syntax before costly Chromium startup (#649)',()=>{
    expect(()=>execFileSync(process.execPath,['--check',fileURLToPath(new URL('../scripts/owned-controls-qa.mjs',import.meta.url))],{stdio:'pipe'})).not.toThrow();
  });

  it('keeps centralized Escape dismissal, portal rendering and focus restoration infrastructure',()=>{
    for(const source of [selectSource,dateSource]){
      expect(source).toContain('createPortal');
      expect(source).toContain('useModalFocus');
      expect(source).toContain('()=>setOpen(false)');
    }
    expect(modalFocusSource).toContain("shortcutMatches(event, 'dismiss')");
    expect(shortcutSource).toContain("if (id === 'dismiss') return 'Esc'");
    expect(modalFocusSource).toContain('onCloseRef.current()');
    expect(modalFocusSource).toContain('acquireModalScrollLock()');
    expect(modalFocusSource).toContain('const unlocked=releaseScrollLock()');
    expect(modalFocusSource).toContain('if(opener.current?.isConnected)opener.current.focus');
    expect(modalFocusSource).toContain('const hasDestination=focused instanceof HTMLElement');
    expect(modalFocusSource).toContain('requestAnimationFrame(()=>{');
    expect(modalFocusSource).toContain("event.key !== 'Tab'");
    expect(modalFocusSource).toContain('canReceiveFocus(preferredTarget)');
    expect(modalFocusSource).toContain('element.tabIndex>=0');
    expect(modalFocusSource).toContain('!root.contains(document.activeElement)');
    expect(modalFocusSource).toContain('const currentIndex=current?items.indexOf(current):-1');
    expect(modalFocusSource).toContain('(currentIndex+1)%items.length');
    expect(modalFocusSource).toContain('(currentIndex-1+items.length)%items.length');
  });
  it('revokes both owned portals atomically when a parent becomes disabled, without committing a stale selection (#649 I02.02/I19.05)',()=>{
    const fixture=readFileSync(new URL('../src/qa.tsx',import.meta.url),'utf8');
    const rendered=readFileSync(new URL('../scripts/owned-controls-qa.mjs',import.meta.url),'utf8');
    const focused=readFileSync(new URL('../.github/workflows/fb-focused-rendered-qa.yml',import.meta.url),'utf8');
    for(const source of [selectSource,dateSource]){
      expect(source).toContain('const active=open&&!disabled');
      expect(source).toContain('useEffect(()=>{if(disabled)setOpen(false)},[disabled])');
      expect(source).toContain("const portal=active&&typeof document!=='undefined'");
      expect(source).toContain('aria-expanded={active}');
      expect(source).toContain('useModalFocus<HTMLElement>(active,');
      expect(source).toContain('if(disabled');
    }
    expect(fixture).toContain("if(screen==='owned-controls-disabled')return <QaOwnedControlsDisabledProbe/>");
    expect(rendered).toContain('live disabled transition closes portalled selectors and calendars');
    const reportingCapture=rendered.slice(rendered.indexOf("console.log('Owned controls QA: earliest reporting month')"));
    expect(reportingCapture).toContain('document.getAnimations()');
    expect(reportingCapture).toContain('Number.isFinite(animation.effect?.getComputedTiming().endTime)');
    expect(reportingCapture.indexOf('earliest reporting month settled')).toBeLessThan(reportingCapture.indexOf('Page.captureScreenshot'));
    expect(rendered).toContain("owned-controls-disabled-mobile-320.png");
    expect(rendered).toContain("portal dismissed on disabled state");
    expect(rendered).toContain('confirmed change after reenable');
    expect(focused).toContain("'owned-controls provider-brand-management settings-tabs quick-entry-reference account-metadata'");
  });
  it('keeps accessible listbox and calendar roles',()=>{
    expect(selectSource).toContain('role="listbox"');
    expect(selectSource).toContain('role="option"');
    expect(selectSource).toContain('role="combobox" aria-haspopup="dialog" aria-expanded={active} aria-controls={active?dialogId:undefined}');
    expect(selectSource).toContain('id={inputProps.id||');
    expect(selectSource).toContain("role=\"listbox\" aria-label={ariaLabel||'Επιλογές'} onKeyDown={move}");
    expect(selectSource).not.toContain('onMouseDown={event=>event.stopPropagation()} onKeyDown={move}');
    const popupQA=readFileSync(new URL('../scripts/owned-controls-qa.mjs',import.meta.url),'utf8');
    expect(popupQA).toContain('Accessibility.getPartialAXTree');
    expect(popupQA).toContain('listbox keys do not hijack close control');
    expect(popupQA).toContain('nested select focus restore and cleared popup reference');
    const realStack=readFileSync(new URL('../scripts/real-stack-browser-e2e.ts',import.meta.url),'utf8');
    expect(realStack).toContain("popup?.matches('[role=dialog][aria-modal=true]')");
    expect(realStack).toContain("!input.hasAttribute('aria-controls')&&!document.getElementById(popupId)&&document.activeElement===input");
    expect(selectSource).toContain('[role="option"][tabindex="0"]');
    expect(selectSource).toContain('tabIndex={option===tabOption?0:-1}');
    expect(selectSource).toContain('onFocus={()=>setFocusedValue(option.value)}');
    expect(dateSource).toContain('.owned-calendar-grid [tabindex="0"]');
    expect(dateSource).toContain('tabIndex={!cell.disabled&&cell.iso===tabDate?0:-1}');
    expect(dateSource).toContain('aria-live="polite" aria-atomic="true"');
    expect(dateSource).toContain('role="grid"');
    expect(dateSource).toContain('role="gridcell"');
    expect(dateSource).toContain('role="row"');
    expect(dateSource).toContain('role="combobox" aria-haspopup="dialog"');
  });
  it('keeps sibling QA bound to visible owned dialog controls and real disclosure state (#655 FP-084)',()=>{
    const recovered=readFileSync(new URL('../scripts/recovered-surface-qa.mjs',import.meta.url),'utf8');
    const taxonomy=readFileSync(new URL('../scripts/taxonomy-management-qa.mjs',import.meta.url),'utf8');
    const budget=readFileSync(new URL('../scripts/budget-rules-qa.mjs',import.meta.url),'utf8');
    const realStack=readFileSync(new URL('../scripts/real-stack-browser-e2e.ts',import.meta.url),'utf8');
    expect(recovered).toContain("input.getAttribute('aria-expanded')==='false'&&!input.hasAttribute('aria-controls')");
    expect(taxonomy).toContain("comboboxOwned.popup==='dialog'&&comboboxOwned.expanded==='false'&&!comboboxOwned.controls");
    expect(taxonomy).toContain('move target selection and focus restoration');
    expect(realStack).toContain("details:not([open])");
    expect(realStack).toContain("if(document.activeElement!==input)return ''");
    expect(realStack).toContain('Budget management disclosure must open before interacting with its controls.');
    expect(realStack.indexOf("'visible budget editor'")).toBeLessThan(realStack.indexOf("await selectOwnedOption('Τύπος ορίου'"));
    expect(budget).toContain("await openBudgetEditor();\n  await screenshot('reports-budget-category-desktop')");
    expect(budget).toContain("await openBudgetEditor();\n  await screenshot('reports-budget-category-mobile')");
    expect(budget).toContain('budget scope selection and focus restoration');
    for(const script of ['recovered-surface-qa.mjs','taxonomy-management-qa.mjs','budget-rules-qa.mjs']){
      expect(()=>execFileSync(process.execPath,['--check',fileURLToPath(new URL('../scripts/'+script,import.meta.url))],{stdio:'pipe'})).not.toThrow();
    }
  });
  it('does not navigate to or select unsupported calendar dates',()=>{
    expect(dateSource).toContain('calendarGrid(month,safeMin,safeMax)');
    expect(dateSource).toContain('calendarFocusDate(from,event.key,{shiftKey:event.shiftKey,min:safeMin,max:safeMax})');
    expect(dateSource).toContain('calendarAdjacentMonth(month,-1,safeMin,safeMax)');
    expect(dateSource).toContain('if(!next||next===from)return');
    expect(dateSource).toContain('disabled={!previousMonth}');
    expect(dateSource).toContain('disabled={!nextMonth}');
    expect(dateSource).toContain('data-date={cell.iso??undefined}');
    expect(dateSource).toContain("if(cell.iso)choose(cell.iso)");
    expect(dateSource).toContain('preferredDate.slice(0,7)');
    const period=readFileSync(new URL('../src/components/PeriodControl.tsx',import.meta.url),'utf8');
    expect(period).toContain('disabled={!previousMonth}');
  });
  it('uses local today and refuses keyboard focus outside date bounds',()=>{
    expect(dateSource).toContain("import { localDateString } from '../lib/localDate'");
    expect(dateSource).toContain('const today=localDateString()');
    expect(dateSource).toContain('focusGridAfterRender.current=true');
    expect(dateSource).toContain('useLayoutEffect(()=>{');
    const calendar=readFileSync(new URL('../src/lib/calendarControl.ts',import.meta.url),'utf8');
    expect(calendar).toContain('return next&&next>=min&&next<=max?next:null');
    expect(dateSource).toContain('isValidDateOnly(value)?value:today');
    expect(dateSource).toContain('querySelector<HTMLButtonElement>');
    expect(dateSource).toContain(':not(:disabled)');
  });
  it('exercises actual calendar week, month and year keyboard navigation, selection and cancellation',()=>{
    const rendered=readFileSync(new URL('../scripts/owned-controls-qa.mjs',import.meta.url),'utf8');
    expect(rendered).toContain('calendar navigation changes focus but not committed value');
    expect(rendered).toContain('calendar month navigation disabled when month has no selectable dates');
    expect(rendered).toContain('month button becoming disabled transfers focus to enabled grid');
    expect(rendered).toContain('calendar keyboard commit or cancel restores launcher');
  });
  it('keeps owned select triggers styled by the common app-control primitive instead of page-local form CSS',()=>{
    expect(selectSource).toContain('className="app-control owned-input"');
    expect(selectSource).toContain("density='default'");
    expect(selectSource).toContain('data-density={density}');
    expect(sharedStyles).toContain('.app-control,.app-input-shell{box-sizing:border-box;width:100%;min-height:var(--control-height)');
    expect(sharedStyles).toContain('.app-control{padding:0 11px}');
    expect(sharedStyles).toContain('.owned-input-shell[data-density=compact]>.app-control{min-height:32px');
    expect(sharedStyles).toContain(':where(button,a[href],input,select,textarea,summary,[tabindex]):focus-visible{outline:0;box-shadow:var(--focus)!important}');
    expect(styles).toContain('.owned-input-shell>.owned-input{padding-right:34px;cursor:pointer}');
    expect(integrationStyles).not.toContain('.settings-form .owned-input-shell>.owned-input');
  });
  it('keeps generic text and multiline controls on the shared app-control contract',()=>{
    expect(textSource).toContain('className={`app-control app-text-input ${className}`.trim()}');
    expect(textareaSource).toContain('className={`app-control app-textarea ${className}`.trim()}');
    expect(sharedStyles).toContain('.app-textarea{padding:10px;resize:vertical}');
    expect(taxonomySource).toContain("import { AppTextInput } from './AppTextInput'");
    expect(taxonomySource.match(/<AppTextInput/g)?.length).toBe(4);
    expect(taxonomySource).not.toMatch(/<input\b/);
    expect(cardCreateSource).toContain("import { AppTextInput } from './AppTextInput'");
    expect(cardCreateSource).toContain('<AppTextInput data-autofocus="true"');
    expect(cardCreateSource).not.toMatch(/<input\b/);
    expect(taxonomyStyles).not.toContain('.taxonomy-add-row input');
    expect(taxonomyStyles).not.toContain('.taxonomy-inline-editor input');
    expect(settingsStyles).not.toContain('.taxonomy-add-subcategory input');
  });
  it('keeps Settings focus and mobile input presentation on shared primitives',()=>{
    expect(settingsStyles).not.toContain('.category-icon-pack-switcher>button:focus-visible');
    expect(settingsStyles).not.toMatch(/\.settings-[^\n{]*\b(?:input|textarea)\b[^\n{]*\{[^}]*\b(?:height|min-height|border|border-radius|padding|font-size|outline|box-shadow)\s*:/);
    expect(sharedStyles).toContain('@media(max-width:680px){.app-control,.app-input-shell{font-size:max(16px,var(--ux-body-size))}');
  });
  it('keeps account editor text and select presentation shared while preserving semantic checkboxes',()=>{
    expect(accountSource).toContain("import { AppTextInput } from './AppTextInput'");
    expect(accountSource.match(/<AppTextInput/g)?.length).toBe(3);
    const rawInputs=accountSource.match(/<input\b[^>]*>/g)??[];
    expect(rawInputs).toHaveLength(3);
    expect(rawInputs.every(input=>input.includes('type="checkbox"'))).toBe(true);
    expect(accountStyles).not.toContain('.account-management-field input{');
    expect(accountStyles).not.toContain('.account-management-select>.owned-input');
    expect(accountStyles).not.toContain('.owned-select-popover:is(');
  });
  it('keeps owned popovers viewport-contained and mobile-safe',()=>{
    expect(styles).toMatch(/\.owned-popover-backdrop\s*\{\s*position:fixed;inset:0/);
    expect(styles).toContain('max-height:min(72dvh,620px)');
    expect(styles).toContain('.owned-option-list{overflow:auto');
    expect(sharedStyles).toContain('@media(max-width:680px){.app-control,.app-input-shell{font-size:max(16px,var(--ux-body-size))}');
    expect(sharedStyles).toContain('.owned-input-shell[data-density=compact]>.app-control{min-height:44px;font-size:max(16px,var(--ux-body-size))}');
  });
  it('keeps browser-native select, date, datalist and page-owned textarea controls out of application pages and components',()=>{
    const sources=[...files('src/pages'),...files('src/components')].map(file=>({file,text:readFileSync(file,'utf8')}));
    const nativeSelects=sources.filter(({text})=>/<select\b/.test(text)).map(({file})=>file);
    const nativeDates=sources.filter(({text})=>/<input\b[^>]*\btype\s*=\s*["']date["']/i.test(text)).map(({file})=>file);
    const nativeDatalists=sources.filter(({text})=>/<datalist\b/.test(text)).map(({file})=>file);
    const pageOwnedTextareas=sources.filter(({file,text})=>/<textarea\b/.test(text)&&!file.endsWith('AppTextarea.tsx')).map(({file})=>file);
    expect(nativeSelects).toEqual([]);
    expect(nativeDates).toEqual([]);
    expect(nativeDatalists).toEqual([]);
    expect(pageOwnedTextareas).toEqual([]);
  });
});
