import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { extname } from 'node:path';

const apiManifest=new URL('../api/package.json',import.meta.url);
let auditCompiler;

// TypeScript's pinned API compiler exposes the JS parser API; the root native
// compiler remains responsible for application type checking and builds.
export function loadAuditCompiler(){
  if(auditCompiler)return auditCompiler;
  const expected=JSON.parse(readFileSync(apiManifest,'utf8')).devDependencies.typescript;
  const ts=createRequire(apiManifest)('typescript');
  if(ts.version!==expected)throw new Error('Audit TypeScript compiler does not match the pinned API version');
  auditCompiler=ts;
  return ts;
}

export function parseModuleSource(ts,fileName,source){
  const ext=extname(fileName).toLowerCase();
  const kind=ext==='.tsx'?ts.ScriptKind.TSX:ext==='.jsx'?ts.ScriptKind.JSX:['.js','.mjs','.cjs'].includes(ext)?ts.ScriptKind.JS:ts.ScriptKind.TS;
  const sf=ts.createSourceFile(fileName,source,ts.ScriptTarget.Latest,true,kind);
  if(!Array.isArray(sf.parseDiagnostics))throw new Error('TypeScript parser did not expose diagnostics');
  return sf;
}

// Only explicit runtime module references. Type-only imports/exports and
// ImportTypeNode (including typeof import(...)) are not runtime graph edges.
// Computed import and require calls are separate review signals in the audit.
export function runtimeModuleEdge(ts,node){
  const literal=value=>value&&(ts.isStringLiteral(value)||ts.isNoSubstitutionTemplateLiteral(value));
  const edge=(kind,value)=>literal(value)?{kind,specifier:value.text}:null;
  if(ts.isImportDeclaration(node)){
    const clause=node.importClause;
    if(clause?.isTypeOnly)return null;
    const named=clause?.namedBindings;
    if(!clause?.name&&named&&ts.isNamedImports(named)&&named.elements.length&&named.elements.every(element=>element.isTypeOnly))return null;
    return edge('static',node.moduleSpecifier);
  }
  if(ts.isExportDeclaration(node)){
    const clause=node.exportClause;
    if(node.isTypeOnly||(clause&&ts.isNamedExports(clause)&&clause.elements.length&&clause.elements.every(element=>element.isTypeOnly)))return null;
    return edge('static',node.moduleSpecifier);
  }
  if(ts.isImportEqualsDeclaration(node)&&!node.isTypeOnly&&ts.isExternalModuleReference(node.moduleReference))return edge('static',node.moduleReference.expression);
  if(ts.isCallExpression(node)&&node.expression.kind===ts.SyntaxKind.ImportKeyword)return edge('dynamic',node.arguments[0]);
  return null;
}

export function moduleSpecifiers(source,{includeDynamic=true,fileName='source.ts'}={}){
  const ts=loadAuditCompiler();
  const sf=parseModuleSource(ts,fileName,source);
  if(sf.parseDiagnostics.length)throw new Error('Cannot inspect module graph: '+fileName+' ('+sf.parseDiagnostics.length+' parse diagnostics)');
  const specs=[];
  function visit(node){
    const edge=runtimeModuleEdge(ts,node);
    if(edge&&(edge.kind==='static'||includeDynamic))specs.push(edge.specifier);
    ts.forEachChild(node,visit);
  }
  visit(sf);
  return specs;
}
