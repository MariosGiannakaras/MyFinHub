import {readFileSync} from 'node:fs';
import {describe,expect,it} from 'vitest';

const readJson=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const root=readJson('package.json');
const rootLock=readJson('package-lock.json');
const desktop=readJson('desktop/package.json');
const desktopLock=readJson('desktop/package-lock.json');

describe('Web/Windows release candidate version synchronization',()=>{
  it('uses the same valid semver for the app, desktop and lockfile roots',()=>{
    expect(root.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(desktop.version).toBe(root.version);
    expect(rootLock.version).toBe(root.version);
    expect(rootLock.packages[''].version).toBe(root.version);
    expect(desktopLock.version).toBe(desktop.version);
    expect(desktopLock.packages[''].version).toBe(desktop.version);
    expect(desktopLock.packages['..'].version).toBe(root.version);
    expect(desktopLock.packages['..'].name).toBe(root.name);
  });
  it('preserves the published Windows download identity until an actual new installer exists',()=>{
    const readme=readFileSync('README.md','utf8');
    const published=readme.match(/releases\/download\/myfinhub-v(\d+\.\d+\.\d+)\/MyFinHub-Setup-(\d+\.\d+\.\d+)-x64\.exe/);
    expect(published).not.toBeNull();
    expect(published?.[1]).toBe(published?.[2]);
    const current=root.version.split('.').map(Number);
    const lastPublished=(published?.[1]||'0.0.0').split('.').map(Number);
    const comparison=current[0]-lastPublished[0]||current[1]-lastPublished[1]||current[2]-lastPublished[2];
    expect(comparison).toBeGreaterThanOrEqual(0);
    expect(desktop.build.win.artifactName).toBe('MyFinHub-Setup-${version}-${arch}.${ext}');
    expect(readFileSync('CHANGELOG.md','utf8')).toContain('## [Unreleased]');
  });
  it('keeps the linked root dependency snapshot current and the Windows tag derived from the desktop package',()=>{
    // The Windows workspace links the root app as file:..; the linked
    // dependency metadata must track the complete root manifest, not only
    // one test dependency, or later npm updates silently leave stale locks.
    expect(desktopLock.packages['..'].dependencies).toEqual(root.dependencies);
    expect(desktopLock.packages['..'].devDependencies).toEqual(root.devDependencies);
    expect(rootLock.packages[''].dependencies).toEqual(root.dependencies);
    expect(rootLock.packages[''].devDependencies).toEqual(root.devDependencies);
    expect(desktopLock.packages['node_modules/electron'].version).toBe(desktop.devDependencies.electron);
    expect(desktopLock.packages[''].devDependencies['electron-builder']).toBe(desktop.devDependencies['electron-builder']);
    expect(desktop.devDependencies.rheomiq).toBe('file:..');
    expect(readFileSync('.github/workflows/desktop-publish-release.yml','utf8')).toContain('myfinhub-v$version');
  });
  it('rejects vulnerable es-toolkit releases in the web dependency graph',()=>{
    // GHSA-mc5p-3gj7-h877: the first fixed 1.x version is 1.53.1.
    // Inspect nested copies too; npm audit remains the authoritative live gate.
    const entries=Object.entries(rootLock.packages) as [string,{version?:string}][];
    for(const [path,entry] of entries){
      if(!/\/node_modules\/es-toolkit$/.test('/'+path))continue;
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
      const [major,minor,patch]=entry.version!.split('.').map(Number);
      expect(major>1||(major===1&&(minor>53||(minor===53&&patch>=1))),path).toBe(true);
    }
  });
  it('keeps desktop semver on patched versions within each required major line',()=>{
    // GHSA-rfgr-cjwv-66j6: 5.7.3, 6.3.2 and 7.8.6 fix each line.
    // app-builder-lib's narrow ~7.7.3 request requires a scoped override;
    // do not force the nested 5.x and 6.x consumers onto major 7.
    const entries=Object.entries(desktopLock.packages) as [string,{version?:string;dev?:boolean}][];
    for(const [path,entry] of entries){
      if(!/\/node_modules\/semver$/.test('/'+path))continue;
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
      const [major,minor,patch]=entry.version!.split('.').map(Number);
      const patched=major>7||(major===7&&(minor>8||(minor===8&&patch>=6)))||(major===6&&(minor>3||(minor===3&&patch>=2)))||(major===5&&(minor>7||(minor===7&&patch>=3)));
      expect(patched,path).toBe(true);
    }
  });
  it('rejects reintroduction of the vulnerable desktop tar and modern minimatch ranges',()=>{
    // The 2026-12-02 builder/node-gyp advisory chain requires tar >=8.0.2
    // and minimatch >=11.0.8 for the affected >=7 line. Older 3/5 consumers
    // are intentionally not forced onto a new major. npm audit still checks
    // new advisories, including any affecting those older versions.
    const entries=Object.entries(desktopLock.packages) as [string,{version?:string;dev?:boolean}][];
    for(const [path,entry] of entries){
      if(!/\/node_modules\/(tar|minimatch)$/.test('/'+path))continue;
      expect(entry.version).toMatch(/^\d+\.\d+\.\d+$/);
      const [major,minor,patch]=entry.version!.split('.').map(Number);
      if(path.endsWith('/tar')){
        expect(major>8||(major===8&&(minor>0||patch>=2)),path).toBe(true);
      }else if(major>=7){
        expect(major>11||(major===11&&(minor>0||patch>=8)),path).toBe(true);
      }
    }
  });
});
