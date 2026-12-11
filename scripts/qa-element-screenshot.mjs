import { writeFileSync } from 'node:fs';

// Capture the actual asserted control/panel, not an unrelated viewport.
export async function captureQaElement(c, path, selector){
  const clip=await c.call(async function(selector){
    const node=document.querySelector(selector);
    if(!(node instanceof HTMLElement)||!node.getClientRects().length)return null;
    node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const r=node.getBoundingClientRect();
    if(r.width<=0||r.height<=0||getComputedStyle(node).visibility==='hidden')return null;
    const root=document.documentElement;
    const x=Math.max(0,Math.floor(r.left+scrollX-8));
    const y=Math.max(0,Math.floor(r.top+scrollY-8));
    const right=Math.min(root.scrollWidth,Math.ceil(r.right+scrollX+8));
    const bottom=Math.min(root.scrollHeight,Math.ceil(r.bottom+scrollY+8));
    if(right<=x||bottom<=y)return null;
    return {x,y,width:right-x,height:bottom-y,scale:1};
  }.toString(),[selector]);
  if(!clip)throw new Error('Missing visible QA capture target: '+selector);
  const image=await c.send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,clip});
  writeFileSync(path,Buffer.from(image.data,'base64'));
}
