// Browser-side diagnostic; serialize with .toString() for the existing CDP QA clients.
// All inputs are synthetic QA DOM. Never inspect real owner finance or card data.
export async function inspectIconPresentation(selector,kind='icon'){
  const root=document.documentElement,rootStyle=getComputedStyle(root);
  const canvasColor=rootStyle.getPropertyValue('--canvas').trim();
  if(!['light','dark'].includes(root.dataset.theme)||!canvasColor||!CSS.supports('color',canvasColor))throw new Error('Presentation QA requires the initialized semantic theme');
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx)throw new Error('Cannot resolve computed color');
  const paint=colors=>{
    ctx.clearRect(0,0,1,1);
    for(const color of colors){if(!CSS.supports('color',color))throw new Error('Invalid computed presentation color: '+color);ctx.fillStyle=color;ctx.fillRect(0,0,1,1)}
    return [...ctx.getImageData(0,0,1,1).data];
  };
  const background=node=>{
    const colors=[];
    for(let ancestor=node;ancestor;ancestor=ancestor.parentElement){
      const color=getComputedStyle(ancestor).backgroundColor;
      colors.unshift(color);
      if(paint([color])[3]===255)break;
    }
    colors.unshift(canvasColor);
    return paint(colors);
  };
  const luminance=rgb=>rgb.slice(0,3).map(v=>{const x=v/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4}).reduce((total,v,i)=>total+v*[.2126,.7152,.0722][i],0);
  const contrast=(a,b)=>{if(a[3]!==255||b[3]!==255)return 0;const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
  const nodes=[...document.querySelectorAll(selector)].filter(node=>{
    const r=node.getBoundingClientRect();return r.width>0&&r.height>0&&getComputedStyle(node).visibility!=='hidden';
  });
  const failures=[];let customColors=0;
  for(const [index,node] of nodes.entries()){
    if(kind==='label'){
      const range=document.createRange();range.selectNodeContents(node);
      const box=node.getBoundingClientRect();
      const outside=[...range.getClientRects()].some(r=>r.left<box.left-1||r.right>box.right+1||r.top<box.top-1||r.bottom>box.bottom+1);
      if(outside||node.scrollWidth>node.clientWidth+1||node.scrollHeight>node.clientHeight+1)failures.push({index,reason:'clipped-label'});
      continue;
    }
    const glyph=kind==='icon'?(node.matches('svg')?node:node.querySelector('svg')):node;
    if(!glyph){failures.push({index,reason:'missing-svg'});continue}
    const box=node.getBoundingClientRect(),ink=glyph.getBoundingClientRect();
    if(kind==='icon'&&(Math.abs(box.width-box.height)>1||ink.width<=0||ink.height<=0||ink.left<box.left-1||ink.right>box.right+1||ink.top<box.top-1||ink.bottom>box.bottom+1))failures.push({index,reason:'non-square-or-clipped-glyph',box:[box.width,box.height],glyph:[ink.width,ink.height]});
    // Explicit owner colors are preserved and not silently normalized.
    if(kind==='icon'&&(node.style.color||node.querySelector('.category-icon-glyph[style*="color"]'))){customColors++;continue}
    const foreground=paint([getComputedStyle(glyph).color]);
    let ratio=contrast(foreground,background(node));
    if(kind==='navigation'){
      const image=getComputedStyle(node).backgroundImage;
      if(image!=='none'){
        // The approved active navigation uses an opaque two-stop linear gradient.
        // Check the real computed stops instead of treating transparent backgroundColor as white.
        const stops=image.match(/^linear-gradient\(\s*[\d.]+deg,\s*(rgb\([^()]+\)),\s*(rgb\([^()]+\))\)$/);
        if(!stops){failures.push({index,reason:'unsupported-navigation-background',image});continue}
        ratio=Math.min(contrast(foreground,paint([stops[1]])),contrast(foreground,paint([stops[2]])));
      }
    }
    if(ratio<(kind==='icon'?3:4.5))failures.push({index,reason:'contrast',ratio});
  }
  return {count:nodes.length,failures,customColors,theme:document.documentElement.dataset.theme};
}

// Capture-only readiness; product motion and themes remain unchanged.
export async function inspectSettledPresentation(expectedTheme=null,requirePlanningChart=false){
  const root=document.documentElement,canvasColor=getComputedStyle(root).getPropertyValue('--canvas').trim();
  if(!['light','dark'].includes(root.dataset.theme)||!canvasColor||!CSS.supports('color',canvasColor))throw new Error('Screenshot QA requires the initialized semantic theme');
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const visible=node=>{if(!(node instanceof Element))return false;const r=node.getBoundingClientRect(),s=getComputedStyle(node);return r.width>0&&r.height>0&&r.bottom>=0&&r.top<=innerHeight&&r.right>=0&&r.left<=innerWidth&&s.visibility!=='hidden'&&s.display!=='none'};
  const pending=document.getAnimations().filter(anim=>{
    const target=anim.effect?.target;
    return anim.playState==='running'&&Number.isFinite(anim.effect?.getComputedTiming()?.endTime)&&visible(target);
  }).length;
  const images=[...document.images].filter(img=>visible(img)&&!img.complete).length;
  const host=document.querySelector('.planning-portfolio-trend');
  const chartReady=!requirePlanningChart||!visible(host)||[...host.querySelectorAll('.recharts-area path')].some(path=>{try{const box=path.getBBox(),style=getComputedStyle(path);return box.width>2&&box.height>2&&(style.stroke!=='none'||style.fill!=='none')}catch{return false}});
  const theme=document.documentElement.dataset.theme;
  return {ready:pending===0&&images===0&&chartReady&&(!expectedTheme||theme===expectedTheme),theme,pending,images,chartReady};
}

/** Both appearance radio groups must expose complete, contained labels, not just fit the document. */
export async function inspectAppearanceChoiceFit(){
  await document.fonts.ready;
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  const panel=document.querySelector('.settings-general-appearance');
  const groups=[...panel?.querySelectorAll('.text-size-picker[role=radiogroup]')||[]];
  const failures=[];
  const labels=groups.map(group=>{
    const buttons=[...group.querySelectorAll('button[role=radio]')];
    const groupBox=group.getBoundingClientRect();
    if(buttons.length!==3||buttons.filter(button=>button.getAttribute('aria-checked')==='true').length!==1||buttons.filter(button=>button.tabIndex===0).length!==1||buttons.some(button=>(button.tabIndex===0)!==(button.getAttribute('aria-checked')==='true')))failures.push({group:group.getAttribute('aria-label'),reason:'radio-contract'});
    return buttons.map(button=>{
      const label=button.querySelector('b'),box=button.getBoundingClientRect(),style=getComputedStyle(button);
      const text=label?.textContent?.trim()||'';
      if(!label||!text){failures.push({text,reason:'missing-label'});return text}
      const range=document.createRange();range.selectNodeContents(label);
      const content={left:box.left+parseFloat(style.borderLeftWidth)+parseFloat(style.paddingLeft),right:box.right-parseFloat(style.borderRightWidth)-parseFloat(style.paddingRight),top:box.top+parseFloat(style.borderTopWidth)+parseFloat(style.paddingTop),bottom:box.bottom-parseFloat(style.borderBottomWidth)-parseFloat(style.paddingBottom)};
      const rects=[...range.getClientRects()];
      if(!rects.length||rects.some(rect=>rect.left<content.left-1||rect.right>content.right+1||rect.top<content.top-1||rect.bottom>content.bottom+1)||button.scrollWidth>button.clientWidth+1||button.scrollHeight>button.clientHeight+1)failures.push({text,reason:'label-outside-button-content',width:box.width,rects:rects.map(rect=>({left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom})),content});
      if(box.width<43.5||box.height<43.5||box.left<groupBox.left-1||box.right>groupBox.right+1||box.top<groupBox.top-1||box.bottom>groupBox.bottom+1)failures.push({text,reason:'target-or-group-fit',width:box.width,height:box.height});
      return text;
    });
  });
  const expected=[['Συμπαγές','Κανονικό','Μεγάλο'],['Σύστημα','Φωτεινό','Σκούρο']];
  if(JSON.stringify(labels)!==JSON.stringify(expected))failures.push({reason:'localized-choice-set',labels});
  const overflow=Math.max(document.documentElement.scrollWidth,document.body.scrollWidth)-document.documentElement.clientWidth;
  if(overflow>1)failures.push({reason:'document-overflow',overflow});
  return {labels,failures,overflow,panelWidth:panel?.getBoundingClientRect().width??0};
}
