import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectUiSource, inspectUiStyles } from './ui-ux-inventory.mjs';
import { loadAuditCompiler } from './runtime-module-specifiers.mjs';

test('discovers JSX controls, custom components, spread attributes, motion and programmatic focus without evaluating source',()=>{
  const result=inspectUiSource(loadAuditCompiler(),'fixture.tsx','const View=()=> <motion.div initial={{opacity:0}}><button onClick={()=>target.focus()} disabled/><AppSelect {...props} aria-label="choice"/><div/></motion.div>;');
  assert.deepEqual(result.elements.map(item=>item.tag),['motion.div','button','AppSelect']);
  assert.deepEqual(result.elements[1].attributes,['disabled','onClick']);
  assert.equal(result.elements[2].spread,true);
  assert.equal(result.motionSignals[0].kind,'jsx-motion');
  assert.equal(result.inputSignals[0].kind,'focus');
  assert.throws(()=>inspectUiSource(loadAuditCompiler(),'broken.tsx','const Broken=<button'),/Cannot inventory UI source/);
});
test('discovers CSS state, motion, responsive and reduced-motion ownership',()=>{
  const result=inspectUiStyles('fixture.css','.action:focus-visible{outline:2px solid} .action:hover{transition:opacity 140ms} @media(prefers-reduced-motion:reduce){.action{animation:none}}');
  assert.deepEqual(result.states.map(item=>item.selector),['.action:focus-visible','.action:hover']);
  assert.deepEqual(result.motion.map(item=>item.property),['transition','animation']);
  assert.equal(result.media[0].params,'(prefers-reduced-motion:reduce)');
  assert.throws(()=>inspectUiStyles('broken.css','.a{'),/Unclosed block/);
});
