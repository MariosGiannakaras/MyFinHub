import { Archive, ArrowDown, ArrowUp, ChevronDown, MoveRight, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { categoryTree } from '../lib/categories';
import { CATEGORY_ICON_PACKS, encodeCategoryIconValue } from '../lib/categoryIconRegistry';
import { categoryIconPackOptionCount } from '../lib/categoryIconPackSupport';
import {
  activeCategoryIconPack,
  explicitCategoryIcon,
  explicitSubcategoryIcon,
  resolvedCategoryIcon,
  withCategoryIcon,
  withCategoryIconPack,
  withSubcategoryIconOverride,
  type CategoryKind,
} from '../lib/categoryIconPreferences';
import { ensureCategoryIdentities, retiredCategoryIdentities, retiredSubcategoryIdentities } from '../lib/categoryIdentity';
import {
  taxonomyCategoryId,
  taxonomyIdentityUsageCount,
  taxonomyOperationPreview,
  taxonomyRetirementDependencies,
  taxonomySubcategoryId,
  type TaxonomyOperation,
  type TaxonomyRetirementDependency,
} from '../lib/taxonomyManagement';
import type { FinanceData, FinanceSettings } from '../types';
import { AppSelectInput } from './AppSelectInput';
import { AppTextInput } from './AppTextInput';
import { Button } from './Button';
import { CategoryIconGlyph } from './CategoryIconGlyph';
import { CategoryIconPicker } from './CategoryIconPicker';
import { ConfirmDialog } from './ConfirmDialog';
import { userErrorMessage } from '../lib/userMessage';

const errorMessage=(reason:unknown)=>userErrorMessage(reason,'Η αλλαγή κατηγορίας δεν μπορεί να ολοκληρωθεί.');

type EditingState={type:'category'|'subcategory';id:string;value:string}|null;
type MovingState={id:string;targetCategoryId:string}|null;
type RetirementOperation=Extract<TaxonomyOperation,{type:'retire-category'|'retire-subcategory'}>;
type RetirementState={operation:RetirementOperation;label:string;dependencies:TaxonomyRetirementDependency[]}|null;
type CategoryWorkspaceView='all'|'taxonomy'|'icons';

export function CategoryIconsWorkspace({data,asOf,settings,onChange,onTaxonomyOperation,view='all'}:{data:FinanceData;asOf:string;settings:FinanceSettings;onChange:(settings:FinanceSettings)=>void;onTaxonomyOperation:(operation:TaxonomyOperation)=>Promise<void>;view?:CategoryWorkspaceView}){
  const[kind,setKind]=useState<CategoryKind>('expense');
  const iconPack=activeCategoryIconPack(settings);
  const[categoryDraft,setCategoryDraft]=useState('');
  const[subcategoryDrafts,setSubcategoryDrafts]=useState<Record<string,string>>({});
  const[editing,setEditing]=useState<EditingState>(null);
  const[moving,setMoving]=useState<MovingState>(null);
  const[retirement,setRetirement]=useState<RetirementState>(null);
  const[error,setError]=useState('');
  const operationRef=useRef(false);
  const[operationBusy,setOperationBusy]=useState(false);
  const normalized=useMemo(()=>ensureCategoryIdentities(settings),[settings]);
  const tree=categoryTree(normalized,kind);
  const retiredCategories=useMemo(()=>retiredCategoryIdentities(normalized,kind),[normalized,kind]);
  const retiredSubcategories=useMemo(()=>retiredSubcategoryIdentities(normalized,kind),[normalized,kind]);
  const retiredTotal=retiredCategories.length+retiredSubcategories.length;
  const noun=kind==='expense'?'εξόδων':'εσόδων';
  const showTaxonomy=view!=='icons';
  const showIcons=view!=='taxonomy';
  const title=view==='taxonomy'?'Κατηγορίες':view==='icons'?'Εικονίδια κατηγοριών':'Κατηγορίες & εικονίδια';
  const description=view==='taxonomy'
    ?'Πρόσθεσε, μετονόμασε, ταξινόμησε ή μετέφερε κατηγορίες με stable ταυτότητα. Η «Απόσυρση» τις αφαιρεί μόνο από τις νέες επιλογές αφού τακτοποιήσεις ρητά κάθε ενεργή ή μελλοντική εξάρτηση· το ιστορικό δεν διαγράφεται.'
    :view==='icons'
      ?'Διάλεξε πρώτα βιβλιοθήκη εικονιδίων και μετά όρισε κατηγορία ή υποκατηγορία από τη συμπαγή λίστα. Οι επιλογές αλλάζουν μόνο την παρουσίαση.'
      :'Διαχειρίσου την ταξινόμηση και τα εικονίδια με stable ταυτότητα, χωρίς να αλλοιώνεται το οικονομικό ιστορικό.';

  const perform=async(operation:TaxonomyOperation)=>{
    if(operationRef.current)return false;
    operationRef.current=true;setOperationBusy(true);setError('');
    try{
      taxonomyOperationPreview(normalized,operation);
      await onTaxonomyOperation(operation);
      return true;
    }catch(reason){setError(errorMessage(reason));return false}
    finally{operationRef.current=false;setOperationBusy(false)}
  };
  const changeKind=(next:CategoryKind)=>{if(operationRef.current)return;setKind(next);setEditing(null);setMoving(null);setRetirement(null);setError('')};
  const addCategory=async()=>{if(await perform({type:'add-category',kind,label:categoryDraft}))setCategoryDraft('')};
  const addSubcategory=async(parentId:string)=>{const value=subcategoryDrafts[parentId]??'';if(await perform({type:'add-subcategory',kind,parentId,label:value}))setSubcategoryDrafts(current=>({...current,[parentId]:''}))};
  const saveEdit=async()=>{
    if(!editing)return;
    const operation:TaxonomyOperation=editing.type==='category'
      ?{type:'rename-category',kind,identityId:editing.id,label:editing.value}
      :{type:'rename-subcategory',kind,identityId:editing.id,label:editing.value};
    if(await perform(operation))setEditing(null);
  };
  const saveMove=async()=>{if(moving&&await perform({type:'move-subcategory',kind,identityId:moving.id,targetCategoryId:moving.targetCategoryId}))setMoving(null)};
  const requestRetirement=(operation:RetirementOperation,label:string)=>{
    if(operationRef.current)return;
    try{
      const snapshot:FinanceData={...data,state:{...data.state,settings:normalized}};
      const dependencies=taxonomyRetirementDependencies(snapshot,operation,asOf);
      setRetirement({operation,label,dependencies});
      setError('');
    }catch(reason){setRetirement(null);setError(errorMessage(reason))}
  };
  const confirmRetirement=async()=>{
    if(!retirement||retirement.dependencies.length)return;
    if(await perform(retirement.operation))setRetirement(null);
  };

  return <section className="panel surface-raised category-icons-workspace" data-workspace-view={view} aria-labelledby="category-icons-title" aria-busy={operationBusy}>
    <div className="panel-head">
      <div><span id="category-icons-title">{title}</span><small>{description}</small></div>
    </div>

    {view==='icons'?<div className="category-icon-library" aria-label="Βιβλιοθήκες εικονιδίων">
      <div className="category-icon-library-head"><b>Βιβλιοθήκη εικονιδίων</b><small>Επίλεξε pack. Η επιλογή εφαρμόζεται στο picker που ανοίγεις από τη λίστα παρακάτω.</small></div>
      <div className="category-icon-pack-switcher category-icon-pack-switcher-global" role="group" aria-label="Πακέτο εικονιδίων">
        {CATEGORY_ICON_PACKS.map(item=><button type="button" key={item.id} className={iconPack===item.id?'active':''} aria-pressed={iconPack===item.id} onClick={()=>onChange(withCategoryIconPack(normalized,item.id))} title={item.description}>
          <span className="category-icon-pack-preview" aria-hidden="true"><CategoryIconGlyph iconKey={encodeCategoryIconValue(item.id,'coffee')} size={16}/><CategoryIconGlyph iconKey={encodeCategoryIconValue(item.id,'home')} size={16}/><CategoryIconGlyph iconKey={encodeCategoryIconValue(item.id,'wallet')} size={16}/></span>
          <span><b>{item.label}</b><small>{item.license}{` · ${categoryIconPackOptionCount(item.id).toLocaleString('el-GR')} μοναδικά SVG`}</small></span>
        </button>)}
      </div>
    </div>:null}

    <div className="segmented-control" role="group" aria-label="Τύπος κατηγοριών" inert={operationBusy}>
      <button type="button" className={kind==='expense'?'active':''} aria-pressed={kind==='expense'} onClick={()=>changeKind('expense')}>Έξοδα</button>
      <button type="button" className={kind==='income'?'active':''} aria-pressed={kind==='income'} onClick={()=>changeKind('income')}>Έσοδα</button>
    </div>

    {showTaxonomy?<div className="taxonomy-add-row" inert={operationBusy} role="group" aria-label={`Νέα κατηγορία ${noun}`}>
      <label><span>Νέα κατηγορία</span><AppTextInput value={categoryDraft} onChange={event=>setCategoryDraft(event.target.value)} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();addCategory()}}} placeholder="Όνομα κατηγορίας"/></label>
      <Button type="button" variant="primary" onClick={addCategory}><Plus size={16} aria-hidden="true"/> Προσθήκη</Button>
    </div>:null}
    {showTaxonomy&&error?<div className="form-error taxonomy-error" role="alert">{error}</div>:null}
    {showTaxonomy&&retirement?.dependencies.length?<div className="logic-note compact taxonomy-retirement-blockers" role="status" aria-live="polite" data-taxonomy-retirement-blockers>
      <Archive size={18} aria-hidden="true"/>
      <div><b>Η «{retirement.label}» δεν μπορεί ακόμη να αποσυρθεί.</b><p>Τακτοποίησε εσύ τις παρακάτω ενεργές ή μελλοντικές αναφορές. Δεν θα γίνει αυτόματη μεταφορά, διαγραφή ή αλλαγή σε «Άλλο».</p><ul>{retirement.dependencies.map(item=><li key={`${item.kind}:${item.id}`}>{item.label}</li>)}</ul><Button type="button" variant="secondary" onClick={()=>setRetirement(null)}>Κλείσιμο</Button></div>
    </div>:null}

    <div className="category-icon-category-list taxonomy-category-list" inert={operationBusy}>
      {tree.map((category,categoryIndex)=>{
        const categoryId=taxonomyCategoryId(normalized,kind,category.name);
        if(!categoryId)return null;
        const parentKey=explicitCategoryIcon(normalized,kind,category.name);
        const resolvedParent=resolvedCategoryIcon(normalized,kind,category.name)||'other';
        const otherCategories=tree.map(item=>({id:taxonomyCategoryId(normalized,kind,item.name),name:item.name})).filter((item):item is {id:string;name:string}=>Boolean(item.id&&item.id!==categoryId));
        const categoryUpLabel=`Μετακίνηση ${category.name} προς τα πάνω`;
        const categoryDownLabel=`Μετακίνηση ${category.name} προς τα κάτω`;
        const categoryRenameLabel=`Μετονομασία ${category.name}`;
        const categoryRetireLabel=`Απόσυρση κατηγορίας ${category.name}`;
        const categoryMeta=view==='taxonomy'
          ?`${category.subcategories.length} ${category.subcategories.length===1?'υποκατηγορία':'υποκατηγορίες'}`
          :view==='icons'
            ?(parentKey?'Προσαρμοσμένο εικονίδιο':'Χωρίς ρητή επιλογή εικονιδίου')
            :`${category.subcategories.length} ${category.subcategories.length===1?'υποκατηγορία':'υποκατηγορίες'} · ${parentKey?'προσαρμοσμένο εικονίδιο':'χωρίς ρητή επιλογή'}`;
        return <article className="category-taxonomy-card" key={categoryId} data-category-id={categoryId}>
          <div className="category-taxonomy-head">
            <span className="category-taxonomy-glyph"><CategoryIconGlyph iconKey={resolvedParent} size={20}/></span>
            <div className="category-taxonomy-title"><b>{category.name}</b><small>{categoryMeta}</small></div>
            {showTaxonomy?<div className="taxonomy-row-actions" aria-label={`Ενέργειες κατηγορίας ${category.name}`}>
              <button type="button" disabled={categoryIndex===0} aria-label={categoryUpLabel} title={categoryUpLabel} onClick={()=>perform({type:'reorder-category',kind,identityId:categoryId,direction:'up'})}><ArrowUp size={15} aria-hidden="true"/></button>
              <button type="button" disabled={categoryIndex===tree.length-1} aria-label={categoryDownLabel} title={categoryDownLabel} onClick={()=>perform({type:'reorder-category',kind,identityId:categoryId,direction:'down'})}><ArrowDown size={15} aria-hidden="true"/></button>
              <button type="button" aria-label={categoryRenameLabel} title={categoryRenameLabel} onClick={()=>setEditing({type:'category',id:categoryId,value:category.name})}><Pencil size={15} aria-hidden="true"/></button>
              <button type="button" aria-label={categoryRetireLabel} title={categoryRetireLabel} onClick={()=>requestRetirement({type:'retire-category',kind,identityId:categoryId},category.name)}><Archive size={15} aria-hidden="true"/></button>
            </div>:null}
          </div>

          {showTaxonomy&&editing?.type==='category'&&editing.id===categoryId?<div className="taxonomy-inline-editor" role="group" aria-label={`Μετονομασία κατηγορίας ${category.name}`}><AppTextInput autoFocus value={editing.value} onChange={event=>setEditing({...editing,value:event.target.value})} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();saveEdit()}if(event.key==='Escape')setEditing(null)}}/><Button type="button" variant="primary" onClick={saveEdit}>Αποθήκευση</Button><Button type="button" variant="secondary" aria-label="Ακύρωση μετονομασίας" title="Ακύρωση μετονομασίας" onClick={()=>setEditing(null)}><X size={15} aria-hidden="true"/></Button></div>:null}

          {showIcons?<details className="taxonomy-icon-disclosure">
            <summary>Εικονίδιο κατηγορίας</summary>
            <div className="category-icon-picker-block"><CategoryIconPicker value={parentKey} selectedPack={view==='icons'?iconPack:undefined} showPackSwitcher={view!=='icons'} onChange={iconKey=>onChange(withCategoryIcon(normalized,kind,category.name,iconKey))}/></div>
          </details>:null}

          <details className="taxonomy-icon-disclosure taxonomy-subcategory-disclosure">
            <summary className="taxonomy-subcategory-heading"><div><b>Υποκατηγορίες · {category.subcategories.length}</b><small>{view==='taxonomy'?'Άνοιγμα διαχείρισης και σειράς υποκατηγοριών':'Άνοιγμα υποκατηγοριών και επιλογών εικονιδίων'}</small></div><ChevronDown size={16} aria-hidden="true"/></summary>
            <div className="taxonomy-subcategory-section taxonomy-subcategory-content">
            {showTaxonomy?<div className="taxonomy-add-row taxonomy-add-subcategory" role="group" aria-label={`Νέα υποκατηγορία στην ${category.name}`}>
              <label><span className="sr-only">Νέα υποκατηγορία στην {category.name}</span><AppTextInput value={subcategoryDrafts[categoryId]??''} onChange={event=>setSubcategoryDrafts(current=>({...current,[categoryId]:event.target.value}))} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();addSubcategory(categoryId)}}} placeholder={`Νέα υποκατηγορία στην «${category.name}»`}/></label>
              <Button type="button" variant="secondary" onClick={()=>addSubcategory(categoryId)}><Plus size={15} aria-hidden="true"/> Προσθήκη</Button>
            </div>:null}

            {category.subcategories.length?<div className="taxonomy-subcategory-list" role="list" aria-label={`Υποκατηγορίες ${category.name}`}>
              {category.subcategories.map((subcategory,subcategoryIndex)=>{
                const subcategoryId=taxonomySubcategoryId(normalized,kind,category.name,subcategory);
                if(!subcategoryId)return null;
                const override=explicitSubcategoryIcon(normalized,kind,category.name,subcategory);
                const resolved=resolvedCategoryIcon(normalized,kind,category.name,subcategory)||'other';
                const subcategoryUpLabel=`Μετακίνηση ${subcategory} προς τα πάνω`;
                const subcategoryDownLabel=`Μετακίνηση ${subcategory} προς τα κάτω`;
                const subcategoryRenameLabel=`Μετονομασία ${subcategory}`;
                const subcategoryMoveLabel=`Μεταφορά ${subcategory} σε άλλη κατηγορία`;
                const subcategoryRetireLabel=`Απόσυρση υποκατηγορίας ${subcategory}`;
                return <article className="taxonomy-subcategory-row" role="listitem" key={subcategoryId} data-subcategory-id={subcategoryId}>
                  <div className="taxonomy-subcategory-main"><CategoryIconGlyph iconKey={resolved} size={17}/><div><b>{subcategory}</b><small>{view==='taxonomy'?`Υποκατηγορία της «${category.name}»`:override?'Δικό της εικονίδιο':`Κληρονομεί από «${category.name}»`}</small></div></div>
                  {showTaxonomy?<div className="taxonomy-row-actions" aria-label={`Ενέργειες υποκατηγορίας ${subcategory}`}>
                    <button type="button" disabled={subcategoryIndex===0} aria-label={subcategoryUpLabel} title={subcategoryUpLabel} onClick={()=>perform({type:'reorder-subcategory',kind,identityId:subcategoryId,direction:'up'})}><ArrowUp size={14} aria-hidden="true"/></button>
                    <button type="button" disabled={subcategoryIndex===category.subcategories.length-1} aria-label={subcategoryDownLabel} title={subcategoryDownLabel} onClick={()=>perform({type:'reorder-subcategory',kind,identityId:subcategoryId,direction:'down'})}><ArrowDown size={14} aria-hidden="true"/></button>
                    <button type="button" aria-label={subcategoryRenameLabel} title={subcategoryRenameLabel} onClick={()=>setEditing({type:'subcategory',id:subcategoryId,value:subcategory})}><Pencil size={14} aria-hidden="true"/></button>
                    {otherCategories.length?<button type="button" aria-label={subcategoryMoveLabel} title={subcategoryMoveLabel} onClick={()=>setMoving({id:subcategoryId,targetCategoryId:otherCategories[0].id})}><MoveRight size={14} aria-hidden="true"/></button>:null}
                    <button type="button" aria-label={subcategoryRetireLabel} title={subcategoryRetireLabel} onClick={()=>requestRetirement({type:'retire-subcategory',kind,identityId:subcategoryId},subcategory)}><Archive size={14} aria-hidden="true"/></button>
                  </div>:null}

                  {showTaxonomy&&editing?.type==='subcategory'&&editing.id===subcategoryId?<div className="taxonomy-inline-editor taxonomy-subcategory-editor" role="group" aria-label={`Μετονομασία υποκατηγορίας ${subcategory}`}><AppTextInput autoFocus value={editing.value} onChange={event=>setEditing({...editing,value:event.target.value})} onKeyDown={event=>{if(event.key==='Enter'){event.preventDefault();saveEdit()}if(event.key==='Escape')setEditing(null)}}/><Button type="button" variant="primary" onClick={saveEdit}>Αποθήκευση</Button><Button type="button" variant="secondary" aria-label="Ακύρωση μετονομασίας" title="Ακύρωση μετονομασίας" onClick={()=>setEditing(null)}><X size={14} aria-hidden="true"/></Button></div>:null}

                  {showTaxonomy&&moving?.id===subcategoryId?<div className="taxonomy-move-editor" role="group" aria-label={`Μεταφορά υποκατηγορίας ${subcategory}`}><label><span>Μεταφορά σε</span><AppSelectInput value={moving.targetCategoryId} onChange={event=>setMoving({...moving,targetCategoryId:event.target.value})}>{otherCategories.map(target=><option key={target.id} value={target.id}>{target.name}</option>)}</AppSelectInput></label><Button type="button" variant="primary" onClick={saveMove}>Μεταφορά</Button><Button type="button" variant="secondary" aria-label="Ακύρωση μεταφοράς" title="Ακύρωση μεταφοράς" onClick={()=>setMoving(null)}><X size={14} aria-hidden="true"/></Button></div>:null}

                  {showIcons?<details className="taxonomy-icon-disclosure taxonomy-subcategory-icon"><summary>Εικονίδιο</summary><CategoryIconPicker value={override} selectedPack={view==='icons'?iconPack:undefined} showPackSwitcher={view!=='icons'} inheritedLabel={`Από «${category.name}»`} onChange={iconKey=>onChange(withSubcategoryIconOverride(normalized,kind,category.name,subcategory,iconKey))}/></details>:null}
                </article>;
              })}
            </div>:<p className="empty-inline">Η κατηγορία δεν έχει υποκατηγορίες.</p>}
            </div>
          </details>
        </article>;
      })}
    </div>
    {!tree.length?<p className="empty-inline">Δεν υπάρχουν κατηγορίες {noun}.</p>:null}
    {showTaxonomy&&retiredTotal?<details className="taxonomy-icon-disclosure" data-retired-taxonomy>
      <summary className="taxonomy-subcategory-heading"><div><b>Αποσυρμένες κατηγορίες &amp; υποκατηγορίες · {retiredTotal}</b><small>Μπορείς να επαναφέρεις μια αποσυρμένη επιλογή ή να τη διαγράψεις οριστικά αν δεν έχει χρησιμοποιηθεί πουθενά.</small></div><ChevronDown size={16} aria-hidden="true"/></summary>
      <div className="taxonomy-subcategory-section taxonomy-subcategory-content" inert={operationBusy}>
        <div className="taxonomy-subcategory-list" role="list" aria-label={`Αποσυρμένες κατηγορίες ${noun}`}>
          {retiredCategories.map(record=>{const used=taxonomyIdentityUsageCount(data,kind,record.id);return <article className="taxonomy-subcategory-row" role="listitem" key={record.id} data-retired-category-id={record.id}>
            <div className="taxonomy-subcategory-main"><div><b>{record.label}</b><small>{used>0?`Κατηγορία · ${used} ιστορικές/ενεργές αναφορές`:'Κατηγορία · χωρίς αναφορές'}</small></div></div>
            <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}>
              <Button type="button" variant="secondary" onClick={()=>void perform({type:'restore-category',kind,identityId:record.id})}><RotateCcw size={14} aria-hidden="true"/> Επαναφορά</Button>
              {used===0?<Button type="button" variant="danger" onClick={()=>void perform({type:'delete-unused-category',kind,identityId:record.id})}><Trash2 size={14} aria-hidden="true"/> Οριστική διαγραφή</Button>:null}
            </div>
          </article>})}
          {retiredSubcategories.map(({record,parent})=>{const used=taxonomyIdentityUsageCount(data,kind,record.id);return <article className="taxonomy-subcategory-row" role="listitem" key={record.id} data-retired-subcategory-id={record.id}>
            <div className="taxonomy-subcategory-main"><div><b>{record.label}</b><small>{`Υποκατηγορία της «${parent.label}» · ${used>0?`${used} αναφορές`:'χωρίς αναφορές'}`}</small></div></div>
            <div style={{display:'flex',flexWrap:'wrap',gap:8,alignItems:'center'}}>
              <Button type="button" variant="secondary" onClick={()=>void perform({type:'restore-subcategory',kind,identityId:record.id})}><RotateCcw size={14} aria-hidden="true"/> Επαναφορά</Button>
              {used===0?<Button type="button" variant="danger" onClick={()=>void perform({type:'delete-unused-subcategory',kind,identityId:record.id})}><Trash2 size={14} aria-hidden="true"/> Οριστική διαγραφή</Button>:null}
            </div>
          </article>})}
        </div>
      </div>
    </details>:null}
    {showTaxonomy?<ConfirmDialog
      open={Boolean(retirement&&!retirement.dependencies.length)}
      title={`Απόσυρση «${retirement?.label??''}»`}
      description="Θα αφαιρεθεί από τις ενεργές επιλογές για νέες κινήσεις. Η stable ταυτότητα, τα παλιά ονόματα και όλες οι ιστορικές οικονομικές αναφορές θα παραμείνουν ανέπαφα."
      confirmLabel="Απόσυρση"
      busy={operationBusy}
      onConfirm={confirmRetirement}
      onCancel={()=>{if(!operationRef.current)setRetirement(null)}}
    />:null}
  </section>;
}