const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const output=fs.mkdtempSync(path.join(os.tmpdir(),'armm-modset-import-'));
let parseModsetImport,checkImport,trackedDependencies,unknownVersions;
try {
  execFileSync(path.join(__dirname,'../node_modules/.bin/tsc'),[path.join(__dirname,'../src/lib/modsetImport.ts'),'--module','commonjs','--target','es2020','--skipLibCheck','--outDir',output],{cwd:output,stdio:'pipe'});
  ({parseModsetImport,checkImport,trackedDependencies,unknownVersions}=require(path.join(output,'modsetImport.js')));
} finally {fs.rmSync(output,{recursive:true,force:true});}
test('reads an export in order and treats a missing or blank version as none',()=>{
  const {entries}=parseModsetImport(JSON.stringify([{modId:'bbbb',name:'B',version:'1.2.0'},{modId:'AAAA'},{modId:'CCCC',version:'  '},{modId:'DDDD',version:null}]));
  assert.deepEqual(entries.map(e=>[e.modId,e.version]),[['BBBB','1.2.0'],['AAAA',null],['CCCC',null],['DDDD',null]]);
});
test('names every problem',()=>{
  for(const text of ['[{]','{"modId":"AAAA"}','[]']) assert.equal(parseModsetImport(text).errors.length,1,text);
  const {errors}=parseModsetImport(JSON.stringify([{modId:'AAAA'},{modId:'aaaa'},{name:'x'},{modId:'../x'},{modId:'BBBB',version:2},null,{modId:'CCCC',version:'1.0.0\n[x](y)'},{modId:'DDDD',version:'1.0'},{modId:'EEEE',version:'1.0.0-beta'}]));
  assert.equal(errors.length,8);
  assert.match(errors[0],/already listed as entry 1/);
});
test('checks in batches of eight and follows dependencies once',async()=>{
  const entries=Array.from({length:10},(_,i)=>({modId:'MOD'+i,version:null}));
  const batches=[],progress=[];
  const results=await checkImport(entries,async ids=>{batches.push(ids.length);return ids.map(modId=>({modId,status:'ok',dependencies:modId.startsWith('MOD')?['DEP1','MOD0']:modId==='DEP1'?['DEP2']:[]}));},(done,total)=>progress.push([done,total]),()=>false);
  assert.deepEqual(batches,[8,3,1]);
  assert.equal(results.size,12);
  assert.deepEqual(progress,[[0,10],[8,11],[11,12]]);
});
test('counts only dependencies of mods with a version, transitively',()=>{
  const checks=new Map(Object.entries({A:['D1','B'],B:[],C:['D3'],D1:['D2'],D2:['A'],D3:[]}).map(([modId,dependencies])=>[modId,{modId,dependencies}]));
  assert.deepEqual(trackedDependencies([{modId:'A',version:'1'},{modId:'B',version:null},{modId:'C',version:null}],checks),['D1','D2']);
});
test('hints at versions the Workshop does not list, and only when it lists any',()=>{
  const checks=new Map([['A',{name:'Alpha',versions:['1.0'],latest_version:'2.0'}],['B',{name:'Bravo',versions:[],latest_version:null}]]);
  assert.deepEqual(unknownVersions([{modId:'A',version:'1.0'},{modId:'A',version:'2.0'},{modId:'A',version:null},{modId:'B',version:'7'}],checks),[]);
  assert.deepEqual(unknownVersions([{modId:'A',version:'9'}],checks),['Alpha: version 9 is not listed in the Workshop.']);
});
