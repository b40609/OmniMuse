import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {createOrchestratorHandler} from './http.mjs';

function fixture() {
  const calls=[];
  const control={allowed:true};
  const reader={
    authorized:()=>control.allowed,
    list:async scope=>{
      calls.push(scope.kind);
      const item={id:'one',version:'v1',kind:scope.kind,createdAt:Date.now()-60000,
        readable:true,title:'原始標題',text:'不可外洩',extra:'不可外洩'};
      return {...scope,items:[item,item,{...item,id:'two',project:'別案',title:'不可外洩'},
        {...item,id:'old',createdAt:Date.now()-10*86400000}]};
    },
    read:async scope=>{
      calls.push(scope.id);
      control.during?.();
      return {...scope,item:{...scope,createdAt:Date.now()-60000,readable:true,title:'已選取',version:'v1',text:'選定內容',extra:'不可外洩'}};
    }
  };
  const h=createOrchestratorHandler({dataDir:mkdtempSync(join(tmpdir(),'omnimuse-sources-')),
    routineTickMs:0,sourceReaders:{muse:reader,omnikeep:reader}});
  const store=h.nativeStore;
  const pair=()=>{
    const {bindingId}=store.createPairing({workerId:'omi'}).binding;
    store.mutate(s=>Object.assign(s.bindings[bindingId],{status:'ready',backgroundReplyVerified:true}));
    store.confirmIdentity(bindingId,'fixture',bindingId);
    return bindingId;
  };
  const bindingId=pair();
  async function request(patch={},url='sources') {
    const body={workerId:'omi',bindingId,action:'list',source:'muse',kind:'history',days:7,...patch};
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method:'POST',headers:{},url:'/operator/api/'+url});
    const res={writeHead(status,headers){this.status=status;this.headers=headers;},end(data){this.data=JSON.parse(data);}};
    await h(req,res);
    assert.equal(res.headers['cache-control'],'no-store');
    assert.doesNotMatch(JSON.stringify(res.data),/不可外洩/);
    return res;
  }
  return {calls,control,request,h,pair,reader};
}

test('D03.02 D14.03 只列授權的版本索引，分開讀取文字與保留原始時間',async()=>{
  const {request,calls,h}=fixture();
  assert.deepEqual(calls,[]);
  assert.equal((await request()).data.items.length,1);
  assert.equal((await request({days:30})).data.items.length,2);
  assert.equal((await request({days:0})).status,409);
  assert.equal((await request({kind:'unfinished'})).data.items[0].title,'原始標題');
  assert.equal((await request({kind:'artifact'})).data.items[0].version,'v1');
  assert.deepEqual(calls,['history','history','unfinished','artifact']);
  assert.deepEqual((await request({action:'read',id:'one',version:'v1'})).data,{text:'選定內容'});
  assert.equal((await request({action:'read',id:'one',version:'v0'})).status,409);
  assert.equal((await request({workerId:'muse-trial'})).status,409);
  assert.equal(h.ledger.listTasks().length,0);
  assert.doesNotMatch(JSON.stringify(h.ledger.load()),/選定內容|原始標題/);
});
test('D07.04 選配收藏唯讀，權限與換綁在等待途中仍生效',async()=>{
  const {control,request,calls,pair,reader,h}=fixture();
  const read={action:'read',id:'one',version:'v1',source:'omnikeep',kind:'bookmark'};
  assert.equal((await request({...read,action:'mark-read'})).status,409);
  assert.equal((await request({...read,source:'muse'})).status,409);
  assert.deepEqual(calls,[]);
  assert.equal((await request(read)).data.text,'選定內容');
  control.during=()=>{control.allowed=false;};
  assert.equal((await request(read)).status,409);
  assert.equal((await request(read)).status,409);
  assert.equal(calls.length,2);
  control.allowed=true;
  reader.list=()=>{throw Error('不可外洩');};
  assert.equal((await request()).status,409);
  const state=h.ledger.load();
  state.desk.mode='fresh';
  h.ledger.save(state);
  assert.equal((await request(read)).status,409);
  assert.equal(calls.length,2);
  state.desk.mode='normal';
  h.ledger.save(state);
  control.during=pair;
  assert.equal((await request(read)).status,409);
  assert.equal(calls.length,3);
});

test('D06.06 缺核准能力、拒絕授權及未知來源都不呼叫讀取',async()=>{
  for(const source of ['muse','omnikeep','other']){
    for(const missing of ['authorized','list','read','denied']){
      const {reader,calls,control,request,h}=fixture();
      h.library?.setSourceAccess('omnikeep',true);
      if(missing==='denied') control.allowed=false;
      else delete reader[missing];
      const response=await request({source,kind:source==='muse'?'history':'bookmark'});
      assert.equal(response.status,409);
      assert.deepEqual(calls,[]);
    }
  }
});
