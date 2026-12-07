function stripComments(source){
  let out='',i=0,state='code',quote='';
  while(i<source.length){
    const c=source[i],n=source[i+1];
    if(state==='code'){
      if(c==='/'&&n==='/'){state='line';out+='  ';i+=2;continue;}
      if(c==='/'&&n==='*'){state='block';out+='  ';i+=2;continue;}
      if(c==="'"||c==='"'||c==='`'){state='string';quote=c;out+=c;i++;continue;}
      out+=c;i++;continue;
    }
    if(state==='line'){
      if(c==='\n'){state='code';out+='\n';}else out+=' ';
      i++;continue;
    }
    if(state==='block'){
      if(c==='*'&&n==='/'){state='code';out+='  ';i+=2;}else{out+=c==='\n'?'\n':' ';i++;}
      continue;
    }
    if(state==='string'){
      out+=c;
      if(c==='\\'&&i+1<source.length){out+=source[i+1];i+=2;continue;}
      if(c===quote){state='code';quote='';}
      i++;continue;
    }
  }
  return out;
}

function splitSpecifiers(text){return text.split(',').map(item=>item.trim()).filter(Boolean)}
function namedClauseIsTypeOnly(clause){
  const match=clause.match(/^\{([\s\S]*?)\}$/);
  if(!match)return false;
  const items=splitSpecifiers(match[1]);
  return items.length>0&&items.every(item=>/^type\s+/.test(item));
}

export function moduleSpecifiers(source,{includeDynamic=true}={}){
  const clean=stripComments(source);
  const specs=[];

  const importFrom=/^\s*import\s+([^;]*?)\s+from\s+['"]([^'"]+)['"]\s*;?/gm;
  for(const match of clean.matchAll(importFrom)){
    const clause=match[1].trim();
    if(/^type\b/.test(clause)||namedClauseIsTypeOnly(clause))continue;
    specs.push(match[2]);
  }

  const sideEffect=/^\s*import\s+['"]([^'"]+)['"]\s*;?/gm;
  for(const match of clean.matchAll(sideEffect))specs.push(match[1]);

  const exportFrom=/^\s*export\s+(type\s+)?(\*|\{[\s\S]*?\})\s+from\s+['"]([^'"]+)['"]\s*;?/gm;
  for(const match of clean.matchAll(exportFrom)){
    if(match[1]||(match[2]!=='*'&&namedClauseIsTypeOnly(match[2])))continue;
    specs.push(match[3]);
  }

  const dynamicRe=/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  if(includeDynamic)for(const match of clean.matchAll(dynamicRe))specs.push(match[1]);
  return specs;
}
