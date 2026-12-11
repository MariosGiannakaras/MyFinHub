import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const editor=fs.readFileSync(path.join(process.cwd(),'src/components/LegacyTransactionEditor.tsx'),'utf8');

describe('LegacyTransactionEditor shared action primitive ownership',()=>{
  it('moves the generic dialog actions to shared Button/IconButton primitives',()=>{
    expect(editor).toContain("from './Button'");
    expect(editor).toContain("from './IconButton'");
    expect(editor.match(/<Button/g)).toHaveLength(3);
    expect(editor.match(/<IconButton/g)).toHaveLength(1);
    expect(editor.match(/<Button[^>]+variant=\"primary\"/g)).toHaveLength(1);
    expect(editor.match(/<Button[^>]+variant=\"secondary\"/g)).toHaveLength(1);
    expect(editor).toContain('<IconButton type="button" aria-label="Κλείσιμο επεξεργασίας ιστορικής κίνησης" disabled={saving} onClick={onClose}>');
    expect(editor).toContain('<Button type="button" variant="secondary" disabled={saving} onClick={onClose}>Ακύρωση</Button>');
    expect(editor).toContain('<Button type="button" variant="primary" disabled={saving||mutation.unverified} onClick={()=>void submit()}>');
    expect(editor).toContain('await onSave(normalized)');
    expect(editor).toContain('busy={saving}');
    const visual=fs.readFileSync(path.join(process.cwd(),'scripts/legacy-transaction-management-qa.mjs'),'utf8');
    expect(visual).toContain('settled mobile pending tombstone confirmation');
    expect(visual).toContain('Math.abs(matrix.a-1)<0.005');
    expect(editor).toContain('inert={saving}');
    expect(editor).toContain('onRequestClose={()=>{if(!saving)onClose()}}');
  });

  it('rejects malformed changed amounts before invoking the durable override, without rewriting historical precision',()=>{
    expect(editor).toContain("parseReviewedMoneyInput(amount,type===transaction.type?transaction.amount:undefined,type==='adjustment')");
    expect(editor).toContain("mutation.run(async()=>{await onSave(normalized)}");
    expect(editor).toContain('invalid={Boolean(error && amountInvalid)}');
    expect(editor.indexOf('if (numeric === null || amountInvalid)')).toBeLessThan(editor.indexOf('await onSave(normalized)'));
    expect(editor).not.toContain("Number(amount.replace");
  });

  it('removes direct generic class ownership from this editor',()=>{
    expect(editor).not.toContain('className="save-button"');
    expect(editor).not.toContain('className="secondary"');
    expect(editor).not.toContain('className="icon-button"');
  });
});
