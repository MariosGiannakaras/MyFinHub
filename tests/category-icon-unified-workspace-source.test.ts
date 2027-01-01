import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const workspace=readFileSync(new URL('../src/components/CategoryIconAssignmentWorkspace.tsx',import.meta.url),'utf8');
const settings=readFileSync(new URL('../src/pages/SettingsPage.tsx',import.meta.url),'utf8');
const support=readFileSync(new URL('../src/lib/categoryIconPackSupport.ts',import.meta.url),'utf8');

describe('unified category icon assignment workspace',()=>{
  it('renders expense and income taxonomies in one assignment list without a type toggle',()=>{
    expect(workspace).toContain("categoryTree(settings,'expense')");
    expect(workspace).toContain("categoryTree(settings,'income')");
    expect(workspace).not.toContain('Τύπος κατηγοριών');
    expect(workspace).not.toContain('>Έξοδα<');
    expect(workspace).not.toContain('>Έσοδα<');
  });

  it('keeps kind only as identity disambiguation and applies edits through canonical preference helpers',()=>{
    expect(workspace).toContain("duplicateNames.has(row.name)");
    expect(workspace).toContain('withCategoryIcon(settings,editor.kind,editor.category,iconKey)');
    expect(workspace).toContain('withSubcategoryIconOverride(settings,editor.kind,editor.category,editor.subcategory,iconKey)');
    expect(workspace).toContain('resolvedCategoryIcon(settings,row.kind,row.name,subcategory)');
  });

  it('uses distinct transient tuple keys for every parent and child editor target',()=>{
    expect(workspace).toContain('JSON.stringify([kind,name,subcategory??null])');
    expect(workspace).toContain("target?rowKey(target.kind,target.category,target.subcategory):''");
    expect(workspace).toContain('const key=rowKey(row.kind,row.name)');
    expect(workspace).toContain('const subKey=rowKey(row.kind,row.name,subcategory)');
    expect(workspace).toContain('const isOpen=targetKey(editor)===key');
    expect(workspace).toContain('const subOpen=targetKey(editor)===subKey');
    expect(workspace).not.toContain('const subKey=\x60${key}:${subcategory}\x60');
  });

  it('uses one shared contextual picker instead of expanding a picker inside a single taxonomy card',()=>{
    expect(workspace).toContain('data-icon-selection-panel');
    expect(workspace).toContain('category-icon-selection-head');
    expect(workspace).toContain('Κλείσιμο επιλογής εικονιδίου');
    expect(workspace).toContain('showPackSwitcher={false}');
    expect(workspace).not.toContain('category-icon-unified-editor');
  });

  it('changes the visible taxonomy preview with the selected family and persists that family',()=>{
    expect(workspace).toContain('const iconPack=activeCategoryIconPack(settings)');
    expect(workspace).toContain('onChange(withCategoryIconPack(settings,item.id))');
    expect(workspace).toContain('categoryIconPackPreviewKeys(item.id).map');
    expect(workspace).toContain('value={editorValue} color={editorResolvedColor} selectedPack={iconPack}');
    expect(workspace).toContain('aria-label={`Κατηγορίες και υποκατηγορίες · προεπισκόπηση');
    expect(workspace).toContain("{packLabel(resolved)} · {explicit?'Προσαρμοσμένο':'Αυτόματο'}");
    expect(support).toContain('categoryIconPackPreviewKeys');
    expect(support).toContain("if(pack==='heroicons'||pack==='bootstrap')return ['shopping','home','flight']");
  });

  it('exposes persistent per-target color controls with automatic reset and live preview',()=>{
    expect(workspace).toContain('withCategoryIconColor');
    expect(workspace).toContain('withSubcategoryIconColor');
    expect(workspace).toContain('type="color"');
    expect(workspace).toContain('editorColorOverride');
    expect(workspace).toContain('color={editorResolvedColor}');
    expect(workspace).toContain('Αυτόματο');
  });

  it('is the Settings Icons surface while Categories keeps taxonomy management',()=>{
    expect(settings).toContain('<CategoryIconAssignmentWorkspace settings={draft}');
    expect(settings).toContain('view="taxonomy"');
    expect(settings).not.toContain('view="icons"');
  });
});
