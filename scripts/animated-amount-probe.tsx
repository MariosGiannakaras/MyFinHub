import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { AnimatedAmount, StaticAmount } from '../src/components/AnimatedAmount';
import { money } from '../src/lib/format';

// Mount the real shared component on the existing synthetic QA page. No
// finance state or production fixture is changed, and the host is removed.
export function mountAnimatedAmountProbe(){
  const host=document.createElement('div');
  host.setAttribute('data-qa-animated-amount','true');
  document.body.appendChild(host);
  const root=createRoot(host);
  function render(value:number,hidden=false,duration=1200){
    flushSync(()=>root.render(<AnimatedAmount value={value} hidden={hidden} duration={duration}/>));
  }
  function renderStatic(value:number,hidden=false){
    flushSync(()=>root.render(<StaticAmount value={value} hidden={hidden}/>));
  }
  function text(){return host.textContent??''}
  function maskLabel(){return host.querySelector('span')?.getAttribute('aria-label')}
  function numeric(){return Number(text().replace(/[\s€\.]/g,'').replace(',','.').replace('−','-'))}
  function dispose(){flushSync(()=>root.unmount());host.remove()}
  return {render,renderStatic,text,numeric,maskLabel,dispose,expected:(value:number)=>money.format(value)};
}
