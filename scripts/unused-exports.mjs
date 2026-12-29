import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadAuditCompiler, parseModuleSource } from './runtime-module-specifiers.mjs';

const root=process.cwd();
const candidateRoots=['src','server','api'];
const consumerRoots=['src','server','api','tests','scripts','desktop'];
const sourceExtensions=new Set(['.ts','.tsx','.mts','.cts','.js','.jsx','.mjs','.cjs']);
const ignoredDirectories=new Set(['node_modules','.git','dist','coverage','release','.build']);
const isSourceFile=file=>sourceExtensions.has(path.extname(file))&&!/\.d\.[cm]?ts$/.test(file);
const relative=(base,file)=>path.relative(base,file).replaceAll(path.sep,'/');
const literal=(ts,node)=>node&&(ts.isStringLiteral(node)||ts.isNoSubstitutionTemplateLiteral(node))?node.text:null;
const hasModifier=(ts,node,kind)=>ts.canHaveModifiers(node)&&ts.getModifiers(node)?.some(modifier=>modifier.kind===kind);
function bindings(ts,name,out){
  if(ts.isIdentifier(name))out.add(name.text);
  else if(ts.isObjectBindingPattern(name)||ts.isArrayBindingPattern(name)){
    for(const element of name.elements)if(ts.isBindingElement(element))bindings(ts,element.name,out);
  }
}
function exportedNames(ts,sf){
  const names=new Set();
  for(const node of sf.statements){
    if(ts.isExportAssignment(node)){names.add(node.isExportEquals?'export=':'default');continue;}
    if(ts.isExportDeclaration(node)){
      const clause=node.exportClause;
      if(clause&&ts.isNamedExports(clause))for(const item of clause.elements)names.add(item.name.text);
      else if(clause&&ts.isNamespaceExport(clause))names.add(clause.name.text);
      // Star re-exports conservatively consume the underlying module. Their
      // transitive namespace is not guessed to be a locally declared export.
      continue;
    }
    if(!hasModifier(ts,node,ts.SyntaxKind.ExportKeyword))continue;
    if(hasModifier(ts,node,ts.SyntaxKind.DefaultKeyword)){names.add('default');continue;}
    if(ts.isVariableStatement(node)){
      for(const declaration of node.declarationList.declarations)bindings(ts,declaration.name,names);
    }else if(node.name&&ts.isIdentifier(node.name))names.add(node.name.text);
  }
  return names;
}
function resolveSpecifier(baseRoot,file,specifier,files){
  const clean=specifier.replace(/[?#].*$/,'');
  let base;
  if(clean.startsWith('./')||clean.startsWith('../'))base=path.resolve(path.dirname(file),clean);
  else if(clean.startsWith('/'))base=path.resolve(baseRoot,clean.slice(1));
  else return null;
  const rel=relative(baseRoot,base);
  if(rel==='..'||rel.startsWith('../')||path.isAbsolute(rel))return null;
  const ext=path.extname(base),candidates=[base];
  const substitutions={'.js':['.ts','.tsx'],'.jsx':['.tsx'],'.mjs':['.mts'],'.cjs':['.cts']};
  if(ext)candidates.push(...(substitutions[ext]??[]).map(suffix=>base.slice(0,-ext.length)+suffix));
  else candidates.push(...[...sourceExtensions].map(suffix=>base+suffix),...[...sourceExtensions].map(suffix=>path.join(base,'index'+suffix)));
  const matches=candidates.filter(candidate=>files.has(candidate));
  // Ambiguous resolution is conservatively handled by retaining all matching
  // consumers rather than declaring one of the declarations dead.
  return matches;
}
function frameworkOwnedExport(baseRoot,file,name){
  const rel=relative(baseRoot,file);
  if(rel==='server/index.ts'&&name==='default')return true;
  if(rel==='src/qaApprovedDashboardFixture.ts'&&name==='qaFinanceData')return true;
  return rel.startsWith('api/')&&['default','config','runtime','maxDuration'].includes(name);
}

export function inspectUnusedExports(ts,baseRoot,sources,candidateFiles){
  const files=new Set(sources.keys()),parsed=new Map(),exports=new Map(),used=new Map(),usedAll=new Set(),dynamicReview=[];
  for(const [file,source] of sources){
    const sf=parseModuleSource(ts,file,source);
    if(sf.parseDiagnostics.length)throw new Error('Cannot inspect export graph: '+relative(baseRoot,file));
    parsed.set(file,sf);
    if(candidateFiles.has(file)){exports.set(file,exportedNames(ts,sf));used.set(file,new Set());}
  }
  for(const [file,sf] of parsed){
    const target=specifier=>typeof specifier==='string'?resolveSpecifier(baseRoot,file,specifier,files)??[]:[];
    const use=(specifier,name)=>{
      for(const item of target(specifier))if(used.has(item))used.get(item).add(name);
    };
    const all=specifier=>{
      for(const item of target(specifier))if(used.has(item))usedAll.add(item);
    };
    // Report computed imports rather than silently marking every possible
    // target used. Constant bindings are a conservative candidate set only.
    // These are not a lexical scope or control-flow proof.
    const constants=new Map();
    function collect(node){
      if(ts.isVariableDeclaration(node)&&ts.isIdentifier(node.name)&&ts.isVariableDeclarationList(node.parent)&&(node.parent.flags&ts.NodeFlags.Const)){
        const value=literal(ts,node.initializer);
        if(value!==null){
          const values=constants.get(node.name.text)??new Set();
          values.add(value);constants.set(node.name.text,values);
        }
      }
      ts.forEachChild(node,collect);
    }
    collect(sf);
    function computed(node,argument){
      const values=argument&&ts.isIdentifier(argument)?[...(constants.get(argument.text)??[])]:[];
      for(const value of values)all(value);
      dynamicReview.push({path:relative(baseRoot,file),line:sf.getLineAndCharacterOfPosition(node.getStart(sf)).line+1,constantCandidates:values});
    }
    function visit(node){
      if(ts.isImportDeclaration(node)){
        const spec=literal(ts,node.moduleSpecifier),clause=node.importClause;
        if(clause?.name)use(spec,'default');
        const named=clause?.namedBindings;
        if(named&&ts.isNamespaceImport(named))all(spec);
        else if(named&&ts.isNamedImports(named))for(const element of named.elements)use(spec,(element.propertyName??element.name).text);
      }else if(ts.isExportDeclaration(node)&&node.moduleSpecifier){
        const spec=literal(ts,node.moduleSpecifier),clause=node.exportClause;
        if(!clause||ts.isNamespaceExport(clause))all(spec);
        else if(ts.isNamedExports(clause))for(const item of clause.elements)use(spec,(item.propertyName??item.name).text);
      }else if(ts.isImportEqualsDeclaration(node)&&ts.isExternalModuleReference(node.moduleReference)){
        all(literal(ts,node.moduleReference.expression));
      }else if(ts.isImportTypeNode(node)&&ts.isLiteralTypeNode(node.argument)){
        const spec=literal(ts,node.argument.literal);
        let qualifier=node.qualifier;
        while(qualifier&&ts.isQualifiedName(qualifier))qualifier=qualifier.left;
        if(qualifier&&ts.isIdentifier(qualifier))use(spec,qualifier.text);else all(spec);
      }else if(ts.isCallExpression(node)&&(node.expression.kind===ts.SyntaxKind.ImportKeyword||(ts.isIdentifier(node.expression)&&node.expression.text==='require'))){
        const spec=literal(ts,node.arguments[0]);
        if(spec!==null)all(spec);else computed(node,node.arguments[0]);
      }
      ts.forEachChild(node,visit);
    }
    visit(sf);
    // Browser QA evaluates an explicit source program through CDP. Its
    // theme-module use is not an import in this Node process's AST. Bind
    // only the two actually invoked exports to a reviewed executable call
    // site; unrelated strings and other members remain review candidates.
    if(relative(baseRoot,file)==='scripts/content-entrance-qa.mjs'){
      function inspectBrowserThemeCall(node){
        if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&
          ts.isIdentifier(node.expression.expression)&&node.expression.expression.text==='c'&&
          node.expression.name.text==='eval'&&node.arguments.length===1&&ts.isTemplateExpression(node.arguments[0])){
          const program=node.arguments[0].getText(sf);
          const spec='/src/lib/theme.ts';
          if(program.includes("const mod=await import('/src/lib/theme.ts');mod.applyThemePreference(")&&
            program.includes("expectedCanvas:mod.themeTokens(")){
            use(spec,'applyThemePreference');
            use(spec,'themeTokens');
          }
        }
        ts.forEachChild(node,inspectBrowserThemeCall);
      }
      inspectBrowserThemeCall(sf);
    }
  }
  const findings=[];
  for(const file of [...candidateFiles].sort()){
    if(usedAll.has(file))continue;
    for(const name of [...(exports.get(file)??[])].sort()){
      if(used.get(file)?.has(name)||frameworkOwnedExport(baseRoot,file,name))continue;
      findings.push({path:relative(baseRoot,file),name});
    }
  }
  return {candidateModules:candidateFiles.size,consumerModules:sources.size,declaredExports:[...exports.values()].reduce((sum,names)=>sum+names.size,0),findings,dynamicReview};
}
function walk(dir,files){
  if(!fs.existsSync(dir))return;
  for(const item of fs.readdirSync(dir,{withFileTypes:true})){
    if(ignoredDirectories.has(item.name))continue;
    const full=path.join(dir,item.name);
    if(item.isDirectory())walk(full,files);
    else if(item.isFile()&&isSourceFile(full))files.add(full);
  }
}
function main(){
  const files=new Set();
  for(const dir of consumerRoots)walk(path.join(root,dir),files);
  for(const item of fs.readdirSync(root,{withFileTypes:true}))if(item.isFile()&&isSourceFile(item.name))files.add(path.join(root,item.name));
  const candidates=new Set([...files].filter(file=>candidateRoots.some(dir=>file.startsWith(path.join(root,dir)+path.sep))));
  if(!candidates.size)throw new Error('Empty unused export candidate scope');
  const sources=new Map([...files].map(file=>[file,fs.readFileSync(file,'utf8')]));
  const report=inspectUnusedExports(loadAuditCompiler(),root,sources,candidates);
  if(process.argv.slice(2).length===1&&process.argv[2]==='--report'){
    process.stdout.write(JSON.stringify(report,null,2)+'\n');
  }else if(process.argv.length!==2){
    throw new Error('Usage: node scripts/unused-exports.mjs [--report]');
  }else{
    console.log('Unused-export check: '+report.findings.length+' conservative finding(s) across '+report.candidateModules+' candidate modules, '+report.declaredExports+' declared exports, '+report.dynamicReview.length+' computed reference(s) requiring separate review.');
    for(const finding of report.findings)console.error(' - '+finding.path+' :: '+finding.name);
  }
  if(report.findings.length)process.exitCode=1;
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{main();}catch(error){console.error(error instanceof Error?error.message:'AST export scan failed');process.exitCode=1;}
}
