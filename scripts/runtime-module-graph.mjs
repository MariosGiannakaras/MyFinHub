import { posix } from 'node:path';

// A back edge is a directed cycle witness, not an enumeration of every
// possible cycle in an SCC. Never reverse a directed witness for display.
export function findDirectedCycles(graph){
  const state=new Map(),stack=[],cycles=[],seen=new Set();
  function visit(file){
    state.set(file,1);stack.push(file);
    for(const dep of [...(graph.get(file)??[])].sort()){
      if(!graph.has(dep))throw new Error('Unaccounted module graph node');
      const status=state.get(dep)??0;
      if(status===0)visit(dep);
      else if(status===1){
        const nodes=stack.slice(stack.lastIndexOf(dep));
        const first=nodes.reduce((min,node,index)=>node<nodes[min]?index:min,0);
        const ordered=[...nodes.slice(first),...nodes.slice(0,first)];
        const witness=[...ordered,ordered[0]];
        const key=JSON.stringify(witness);
        if(!seen.has(key)){seen.add(key);cycles.push(witness);}
      }
    }
    stack.pop();state.set(file,2);
  }
  for(const file of [...graph.keys()].sort())if(!state.has(file))visit(file);
  return cycles.sort((a,b)=>JSON.stringify(a)<JSON.stringify(b)?-1:JSON.stringify(a)>JSON.stringify(b)?1:0);
}

const extensions=['.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs','.json'];
const substitutions={
  '.js':['.ts','.tsx'],
  '.jsx':['.tsx'],
  '.mjs':['.mts'],
  '.cjs':['.cts'],
};

function localCandidates(from,specifier){
  // Literal relative paths only; do not pretend to resolve packages,
  // aliases, computed imports or loaders with arbitrary resolution.
  const path=specifier.split(/[?#]/,1)[0];
  const base=posix.normalize(posix.join(posix.dirname(from),path));
  if(base==='..'||base.startsWith('../')||posix.isAbsolute(base))return [];
  const ext=posix.extname(base);
  if(ext)return [base,...(substitutions[ext]??[]).map(suffix=>base.slice(0,-ext.length)+suffix)];
  return [base,...extensions.map(suffix=>base+suffix),...extensions.map(suffix=>posix.join(base,'index'+suffix))];
}

export function inspectTrackedModuleGraph(files,entries){
  const tracked=new Map(entries.map(entry=>[entry.path,entry]));
  const graph=new Map();
  for(const file of files){
    const entry=tracked.get(file.path);
    if(graph.has(file.path)||entry?.oid!==file.oid||entry.type!=='blob'||!['100644','100755'].includes(entry.mode))
      throw new Error('Invalid source graph inventory');
    graph.set(file.path,new Set());
  }
  const unresolved=[],ambiguous=[],nonModules=[];
  let nonRelativeReferences=0,literalLocalReferences=0;
  for(const file of files){
    for(const [kind,specifiers] of [['static',file.staticEdges],['dynamic',file.dynamicEdges],['require',file.requireEdges]]){
      for(const specifier of specifiers){
        if(!specifier.startsWith('./')&&!specifier.startsWith('../')){
          nonRelativeReferences++;continue;
        }
        literalLocalReferences++;
        const candidates=localCandidates(file.path,specifier).filter(path=>{
          const entry=tracked.get(path);
          return entry?.type==='blob'&&['100644','100755'].includes(entry.mode);
        });
        const edge={from:file.path,kind,specifier};
        if(candidates.length===0){unresolved.push(edge);continue;}
        // Do not guess between source and emitted files or package entry
        // conventions; report ambiguity for explicit review.
        if(candidates.length>1){ambiguous.push({...edge,candidates});continue;}
        const target=candidates[0];
        if(graph.has(target))graph.get(file.path).add(target);
        else nonModules.push({...edge,target});
      }
    }
  }
  const edges=[...graph].flatMap(([from,targets])=>[...targets].sort().map(to=>({from,to})));
  const cycles=findDirectedCycles(graph);
  return {
    scope:'Tracked JS/TS literal relative imports, re-exports, dynamic imports and require calls; external/alias/computed resolution is outside this graph.',
    modules:graph.size,resolvedModuleEdges:edges.length,literalLocalReferences,nonRelativeReferences,
    trackedNonModuleReferences:nonModules.length,unresolvedRelativeReferences:unresolved.length,
    ambiguousRelativeReferences:ambiguous.length,cycleWitnesses:cycles.length,
    edges,nonModules,unresolved,ambiguous,cycles,
  };
}
