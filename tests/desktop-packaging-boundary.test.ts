import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const desktopPackage=JSON.parse(readFileSync('desktop/package.json','utf8')) as {
  dependencies?:Record<string,string>;
  devDependencies?:Record<string,string>;
  overrides?:Record<string,unknown>;
  build?:{files?:string[];extraResources?:Array<{from:string;to:string}>};
};
const desktopLock=JSON.parse(readFileSync('desktop/package-lock.json','utf8')) as {
  packages:Record<string,{version?:string;dev?:boolean}>;
};
const bootstrap=readFileSync('desktop/bootstrap.cjs','utf8');
const main=readFileSync('desktop/main.cjs','utf8');

describe('desktop packaging dependency boundary',()=>{
  it('keeps the root application link development-only so electron-builder cannot recursively ship the repository',()=>{
    expect(desktopPackage.dependencies?.rheomiq).toBeUndefined();
    expect(desktopPackage.devDependencies?.rheomiq).toBe('file:..');
  });

  it('keeps every tar resolution on the reviewed patched development-only version',()=>{
    expect(desktopPackage.overrides?.['tar@<8.2.2']).toBe('8.2.2');
    const tarEntries=Object.entries(desktopLock.packages).filter(([path])=>/(^|\/)node_modules\/tar$/.test(path));
    expect(tarEntries.length).toBeGreaterThan(0);
    for(const [,entry] of tarEntries)expect(entry).toMatchObject({version:'8.2.2',dev:true});
  });

  it('keeps the reviewed js-yaml and affected minimatch resolutions patched and development-only',()=>{
    expect(desktopPackage.devDependencies?.['js-yaml']).toBe('4.3.3');
    expect(desktopPackage.overrides?.['minimatch@>=7.0.0 <11.0.25']).toBe('11.0.25');
    const yamlEntries=Object.entries(desktopLock.packages).filter(([path])=>/(^|\/)node_modules\/js-yaml$/.test(path));
    expect(yamlEntries.length).toBeGreaterThan(0);
    for(const [,entry] of yamlEntries)expect(entry).toMatchObject({version:'4.3.3',dev:true});
    const matchEntries=Object.entries(desktopLock.packages).filter(([path])=>/(^|\/)node_modules\/minimatch$/.test(path));
    expect(matchEntries.length).toBeGreaterThan(0);
    const affected=matchEntries.filter(([,entry])=>Number(entry.version?.split('.')[0])>=7);
    expect(affected.length).toBeGreaterThan(0);
    for(const [,entry] of matchEntries){
      expect(entry.dev).toBe(true);
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
    }
    for(const [,entry] of affected)expect(entry).toMatchObject({version:'11.0.25',dev:true});
  });

  it('ships runtime inputs explicitly instead of importing the root package at runtime',()=>{
    expect(desktopPackage.build?.files).toEqual(expect.arrayContaining([
      'bootstrap.cjs','main.cjs','preload.cjs','runtime-defaults.cjs','package.json',
    ]));
    expect(desktopPackage.build?.extraResources).toEqual(expect.arrayContaining([
      expect.objectContaining({from:'../dist',to:'app/dist'}),
      expect.objectContaining({from:'.build/server/server.mjs',to:'app/server/server.mjs'}),
      expect.objectContaining({from:'.build/runtime/node.exe',to:'app/runtime/node.exe'}),
    ]));
    expect(bootstrap).not.toMatch(/require\(['"]rheomiq/);
    expect(main).not.toMatch(/require\(['"]rheomiq/);
  });
});
