import { execFileSync } from 'node:child_process';
import { extname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { TextDecoder } from 'node:util';
import { inventory } from './clean-code-inventory.mjs';
import { inspectTrackedModuleGraph } from './runtime-module-graph.mjs';
import { loadAuditCompiler, parseModuleSource, runtimeModuleEdge } from './runtime-module-specifiers.mjs';
export { loadAuditCompiler } from './runtime-module-specifiers.mjs';

const decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
const sourceExtensions=new Set(['.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs']);
const uniqueSorted=values=>[...new Set(values)].sort();

export function inspectSource(ts,path,source){
  const sf=parseModuleSource(ts,path,source);
  const line=pos=>sf.getLineAndCharacterOfPosition(pos).line+1;
  const at=node=>line(node.getStart(sf));
  const signals=[],functions=[],statics=[],dynamics=[],requires=[];
  const signal=(kind,node)=>signals.push({kind,line:at(node)});
  const isLiteral=node=>node&&(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node));
  const functionName=node=>{
    const name=node.name??(ts.isVariableDeclaration(node.parent)||ts.isPropertyAssignment(node.parent)?node.parent.name:undefined);
    return name&&(ts.isIdentifier(name)||ts.isStringLiteral(name))?name.text:'<anonymous>';
  };
  const branch=node=>ts.isIfStatement(node)||ts.isConditionalExpression(node)||ts.isForStatement(node)||ts.isForInStatement(node)||ts.isForOfStatement(node)||ts.isWhileStatement(node)||ts.isDoStatement(node)||ts.isSwitchStatement(node)||ts.isTryStatement(node)||ts.isCatchClause(node);
  const decision=node=>(branch(node)&&!ts.isSwitchStatement(node)&&!ts.isTryStatement(node))||ts.isCaseClause(node)||(ts.isBinaryExpression(node)&&[ts.SyntaxKind.AmpersandAmpersandToken,ts.SyntaxKind.BarBarToken,ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind));

  function visit(node,owner,depth){
    if(ts.isFunctionLike(node)&&node.body){
      owner={name:functionName(node),line:at(node),endLine:line(node.getEnd()),parameters:node.parameters.length,decisionEstimate:1,controlNesting:0};
      functions.push(owner);
      depth=0;
    }else if(owner){
      if(decision(node))owner.decisionEstimate++;
      if(branch(node))depth++;
      owner.controlNesting=Math.max(owner.controlNesting,depth);
    }
    const edge=runtimeModuleEdge(ts,node);
    if(edge)(edge.kind==='static'?statics:dynamics).push(edge.specifier);
    if(ts.isCallExpression(node)){
      if(node.expression.kind===ts.SyntaxKind.ImportKeyword&&!edge)signal('nonliteral-dynamic-import',node);
      else if(ts.isIdentifier(node.expression)&&node.expression.text==='require'){
        if(isLiteral(node.arguments[0]))requires.push(node.arguments[0].text);
        else signal('nonliteral-require',node);
      }
    }
    if(node.kind===ts.SyntaxKind.AnyKeyword)signal('explicit-any',node);
    if(ts.isNonNullExpression(node))signal('non-null-assertion',node);
    if(ts.isCatchClause(node)&&node.block.statements.length===0)signal('empty-catch',node);
    ts.forEachChild(node,child=>visit(child,owner,depth));
  }
  visit(sf,null,0);
  const staticEdges=uniqueSorted(statics),dynamicEdges=uniqueSorted(dynamics);
  return {lines:sf.getLineAndCharacterOfPosition(source.length).line+1,parseDiagnostics:sf.parseDiagnostics.map(d=>({code:d.code,line:line(d.start??0)})),functions,signals,staticEdges,dynamicEdges,requireEdges:uniqueSorted(requires)};
}

export function scanTree(cwd,ref,ts){
  const tracked=inventory(cwd,ref);
  const files=[],otherExtensions={};
  for(const entry of tracked.entries){
    const ext=extname(entry.path).toLowerCase();
    if(entry.type!=='blob'||entry.mode==='120000'||!sourceExtensions.has(ext)){
      const label=entry.mode==='120000'||entry.type!=='blob'?'special-git-entry':ext||'(no extension)';
      otherExtensions[label]=(otherExtensions[label]??0)+1;
      continue;
    }
    // Read the exact Git object, not the current worktree or untracked data.
    const bytes=execFileSync('git',['-C',cwd,'cat-file','blob',entry.oid],{maxBuffer:8*1024*1024,stdio:['ignore','pipe','pipe']});
    files.push({path:entry.path,oid:entry.oid,surface:entry.surface,...inspectSource(ts,entry.path,decoder.decode(bytes))});
  }
  const signals={};
  for(const file of files)for(const item of file.signals)signals[item.kind]=(signals[item.kind]??0)+1;
  const totals={tracked:tracked.total,scanned:files.length,other:tracked.total-files.length,parseDiagnostics:files.reduce((sum,file)=>sum+file.parseDiagnostics.length,0),functions:files.reduce((sum,file)=>sum+file.functions.length,0),signals};
  const runtimeGraph=inspectTrackedModuleGraph(files,tracked.entries);
  Object.assign(totals,{
    resolvedModuleEdges:runtimeGraph.resolvedModuleEdges,
    trackedNonModuleReferences:runtimeGraph.trackedNonModuleReferences,
    unresolvedRelativeReferences:runtimeGraph.unresolvedRelativeReferences,
    ambiguousRelativeReferences:runtimeGraph.ambiguousRelativeReferences,
    cycleWitnesses:runtimeGraph.cycleWitnesses,
  });
  return {schemaVersion:1,commit:tracked.commit,tree:tracked.tree,compiler:ts.version,totals,otherExtensions,files,runtimeGraph};
}

function main(args){
  if(args.length!==0&&(args.length!==2||args[0]!=='--ref'||!args[1]))throw new Error('Usage: node scripts/clean-code-source-scan.mjs [--ref <commit-or-ref>]');
  // Complexity and style signals remain advisory; syntax errors are not.
  const report=scanTree(process.cwd(),args[1]??'HEAD',loadAuditCompiler());
  process.stdout.write(JSON.stringify(report,null,2)+'\n');
  if(report.totals.parseDiagnostics||report.runtimeGraph.unresolvedRelativeReferences||report.runtimeGraph.ambiguousRelativeReferences||report.runtimeGraph.cycleWitnesses)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{main(process.argv.slice(2));}catch(error){
    console.error('Clean-code source scan failed: '+(error instanceof Error?error.message:String(error)));
    process.exitCode=1;
  }
}
