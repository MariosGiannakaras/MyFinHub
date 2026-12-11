import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';
describe('reviewed event deletion route parity',()=>{
  it('captures exact linked scope at confirmation opening and uses it on all canonical routes',()=>{
    for(const route of ['Transactions','CreditCard','Loans','Lending','Recurring','Savings']){
      const page=readFileSync('src/pages/'+route+'Page.tsx','utf8');
      expect(page).toContain('reviewEventDeletion(data,');
      expect(page).toContain('deletion.run(async()=>');
      expect(page).toContain('confirmDisabled={deletion.unverified}');
      expect(page).toMatch(/onDeleteEvent\([^,]+,[^)]+\)/);
    }
    const app=readFileSync('src/App.tsx','utf8'),qa=readFileSync('src/qa.tsx','utf8');
    expect(app).toContain('finance.updateDurably(current=>withoutReviewedEvent(current,id,expected))');
    expect(qa).toContain('update(current=>withoutReviewedEvent(current,id,expected))');
    expect(app).toContain('if(!event)return;\n    setEditingEvent(event)');
    expect(app).toContain('initial={editingEvent}');
    expect(qa).toContain('if(!event)return;setEditing(event)');
    expect(qa).toContain('initial={editing}');
  });
});
