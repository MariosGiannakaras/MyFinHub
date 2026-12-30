import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { money } from '../lib/format';

let reducedMotionQuery:MediaQueryList|undefined;
function motionQuery(){
  return reducedMotionQuery??=window.matchMedia('(prefers-reduced-motion: reduce)');
}
function subscribeReducedMotion(notify:()=>void){
  const query=motionQuery();
  query.addEventListener('change',notify);
  return()=>query.removeEventListener('change',notify);
}
function prefersReducedMotion(){return motionQuery().matches}
function serverMotionSnapshot(){return true}

type AmountProps={value:number;hidden?:boolean;className?:string};

// Historical rows render canonical amounts without interpolation or motion
// subscriptions. Keep the existing presentation class and privacy semantics.
export function StaticAmount({value,hidden=false,className=''}:AmountProps){
  if(hidden)return <span className={`animated-amount masked ${className}`.trim()} aria-label="Κρυφό ποσό">••••••</span>;
  return <span className={`animated-amount ${className}`.trim()}>{money.format(value)}</span>;
}

export function AnimatedAmount({value,hidden=false,className='',duration=360}:AmountProps&{duration?:number}){
  const reduced=useSyncExternalStore(subscribeReducedMotion,prefersReducedMotion,serverMotionSnapshot);
  const [display,setDisplay]=useState(value);
  const committedDisplay=useRef(value);
  const previouslyHidden=useRef(hidden);
  const immediate=hidden||reduced||!Number.isFinite(duration)||duration<=0;

  // Retarget from the last committed sample, not the interrupted target.
  useLayoutEffect(()=>{committedDisplay.current=display},[display]);
  useLayoutEffect(()=>{
    const reveal=previouslyHidden.current&&!hidden;
    previouslyHidden.current=hidden;
    const from=committedDisplay.current;
    const to=value;
    if(immediate||reveal||!Number.isFinite(from)||!Number.isFinite(to)||from===to){
      committedDisplay.current=to;
      setDisplay(to);
      return;
    }
    const started=performance.now();
    let frame=0,cancelled=false;
    const tick=(now:number)=>{
      if(cancelled)return;
      const raw=Math.max(0,Math.min(1,(now-started)/duration));
      const eased=1-Math.pow(1-raw,3);
      setDisplay(raw===1?to:from+(to-from)*eased);
      if(raw<1)frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return()=>{cancelled=true;cancelAnimationFrame(frame)};
  },[value,hidden,immediate,duration]);

  return <StaticAmount value={immediate?value:display} hidden={hidden} className={className}/>;
}
