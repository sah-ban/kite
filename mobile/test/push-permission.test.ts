import test from 'node:test';
import assert from 'node:assert/strict';
import {requestPushPermission} from '../src/lib/push-permission';

const undecided={granted:false,canAskAgain:true,status:'undetermined'};
function harness(){
  const saved=new Map<string,string>();let calls=0;
  const storage={getItem:async(key:string)=>saved.get(key)||null,setItem:async(key:string,value:string)=>{saved.set(key,value);}};
  const request=async()=>{calls++;assert.equal(saved.size,1,'automatic prompt must be recorded before the OS dialog');return {granted:true,canAskAgain:true,status:'granted'};};
  return {saved,storage,request,calls:()=>calls};
}

test('automatic permission is requested once and records the decision before showing the OS dialog',async()=>{
  const h=harness();
  const result=await requestPushPermission('automatic',undecided,h.storage,h.request);
  assert.equal(result.granted,true);assert.equal(h.calls(),1);
  assert.deepEqual(await requestPushPermission('automatic',undecided,h.storage,h.request),undecided);
  assert.equal(h.calls(),1);
});
test('denied, already granted and non-requestable permissions never trigger an automatic prompt',async()=>{
  const h=harness();
  for(const status of [{...undecided,status:'denied'},{...undecided,granted:true,status:'granted'},{...undecided,canAskAgain:false}]){
    assert.deepEqual(await requestPushPermission('automatic',status,h.storage,h.request),status);
  }
  assert.equal(h.calls(),0);assert.equal(h.saved.size,0);
  await requestPushPermission('restore',undecided,h.storage,h.request);assert.equal(h.calls(),0);
  await requestPushPermission('resume',undecided,h.storage,h.request);assert.equal(h.calls(),0,'returning from settings never opens another permission dialog');
});
test('a dismissed automatic prompt stays dismissed across visits while manual enabling remains available',async()=>{
  const h=harness();let prompts=0;
  const dismiss=async()=>{prompts++;return undecided;};
  await requestPushPermission('automatic',undecided,h.storage,dismiss);
  await requestPushPermission('automatic',undecided,h.storage,dismiss);
  assert.equal(prompts,1);
  const result=await requestPushPermission('manual',{...undecided,status:'denied'},h.storage,h.request);
  assert.equal(result.granted,true);assert.equal(h.calls(),1);
});
test('automatic prompting fails safely if the prompt marker cannot be stored',async()=>{
  const h=harness(),storage={...h.storage,setItem:async()=>{throw Error('Storage unavailable');}};
  await assert.rejects(requestPushPermission('automatic',undecided,storage,h.request),/Storage unavailable/);
  assert.equal(h.calls(),0);
});
