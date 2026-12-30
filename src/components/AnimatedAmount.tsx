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

  // Ignore a queued old-frame update committed together with new inputs.
  // Only samples from the still-active transition may become its next origin.
  const activeInputs=useRef({value,hidden,immediate,duration});
  useLayoutEffect(()=>{
    const active=activeInputs.current;
    if(Object.is(active.value,value)&&active.hidden===hidden&&active.immediate===immediate&&Object.is(active.duration,duration)){
      committedDisplay.current=display;
    }
  },[display,value,hidden,immediate,duration]);
  useLayoutEffect(()=>{
    const reveal=previouslyHidden.current&&!hidden;
    previouslyHidden.current=hidden;
    const from=committedDisplay.current;
    const to=value;
    activeInputs.current={value,hidden,immediate,duration};
    if(immediate||reveal||!Number.isFinite(from)||!Number.isFinite(to)||from===to){
      committedDisplay.current=to;
      setDisplay(to);
      return;
    }
    // Rebase any already queued old animation state before the next paint.
    setDisplay(from);
    const started=performance.now();
    let frame=0,cancelled=false;
    const tick=(now:number)=>{
      if(cancelled)return;
      const raw=Math.max(0,Math.min(1,(now-started)/duration));
      const eased=1-Math.pow(1-raw,3);
      const next=raw===1?to:from+(to-from)*eased;
      setDisplay(current=>cancelled?current:next);
      if(raw<1)frame=requestAnimationFrame(tick);
    };
    frame=requestAnimationFrame(tick);
    return()=>{cancelled=true;cancelAnimationFrame(frame)};
  },[value,hidden,immediate,duration]);

  return <StaticAmount value={immediate?value:display} hidden={hidden} className={className}/>;
}
