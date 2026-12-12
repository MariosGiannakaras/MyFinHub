import { useEffect, useId, useRef, type ReactNode } from 'react';

type PageHeaderProps={
  eyebrow?:ReactNode;
  title:ReactNode;
  description?:ReactNode;
  leading?:ReactNode;
  actions?:ReactNode;
  trailing?:ReactNode;
  className?:string;
  id?:string;
};

export function PageHeader({
  eyebrow,
  title,
  description,
  leading,
  actions,
  trailing,
  className='',
  id,
}:PageHeaderProps){
  const headingRef=useRef<HTMLHeadingElement>(null);
  const headingId=useId();
  useEffect(()=>{
    const heading=headingRef.current;
    const workspace=heading?.closest<HTMLElement>('#main-workspace');
    if(!heading||!workspace)return;
    // Lending and Attention mount distinct responsive headings. Only the
    // currently visible one may name the shared workspace, including on resize.
    const visible=()=>heading.isConnected&&!heading.closest('[inert]')&&heading.getClientRects().length>0&&getComputedStyle(heading).visibility!=='hidden';
    const syncHeading=()=>{
      if(visible())workspace.setAttribute('aria-labelledby',headingId);
      else if(workspace.getAttribute('aria-labelledby')===headingId)workspace.removeAttribute('aria-labelledby');
    };
    syncHeading();
    const observer=new ResizeObserver(syncHeading);
    observer.observe(heading);
    const frame=requestAnimationFrame(()=>{
      if(!visible())return;
      syncHeading();
      const active=document.activeElement;
      if(active===document.body||active?.closest('.sidebar nav,.mobile-nav,.brand-home-button'))
        workspace.focus({ preventScroll: true });
    });
    return ()=>{
      cancelAnimationFrame(frame);
      observer.disconnect();
      if(workspace.getAttribute('aria-labelledby')===headingId)workspace.removeAttribute('aria-labelledby');
    };
  },[headingId]);
  const classes=['page-heading',className].filter(Boolean).join(' ');
  return <section id={id} className={classes}>
    {leading}
    <div>
      {eyebrow?<span className="eyebrow">{eyebrow}</span>:null}
      <h1 id={headingId} ref={headingRef}>{title}</h1>
      {description}
    </div>
    {actions?<div className="heading-actions">{actions}</div>:trailing}
  </section>;
}
