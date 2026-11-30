import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';

type Permission={granted:boolean;canAskAgain:boolean;status:string};
const denied:Permission={granted:false,canAskAgain:false,status:'denied'};
const granted:Permission={granted:true,canAskAgain:true,status:'granted'};
async function harness(permission:Permission){
  const state={permission,nextPermission:granted,fid:37,enabled:false,previous:undefined as undefined|{installationId:string;token:string;enabled:boolean},prompts:0,settings:0,settingsFailure:false,registrations:[] as unknown[],saved:new Map<string,string>(),listeners:new Set<(value:string)=>void>(),dirty:false,slots:[] as any[],cursor:0,effects:[] as (()=>void)[],context:null as any,appState:'active'};
  const mocks:Record<string,string>={
    react:`const same=(a,b)=>a&&b&&a.length===b.length&&a.every((value,index)=>value===b[index]);
      export const createContext=()=>({Provider:'provider'});export const useContext=()=>state.context;
      export const useRef=initial=>{const index=state.cursor++;return state.slots[index]||=( {current:initial} );};
      export const useState=initial=>{const index=state.cursor++;if(!state.slots[index])state.slots[index]={value:initial};return [state.slots[index].value,next=>{const value=typeof next==='function'?next(state.slots[index].value):next;if(!Object.is(value,state.slots[index].value)){state.slots[index].value=value;state.dirty=true;}}];};
      export const useCallback=(fn,deps)=>{const index=state.cursor++;if(!same(state.slots[index]?.deps,deps))state.slots[index]={fn,deps};return state.slots[index].fn;};
      export const useEffect=(fn,deps)=>{const index=state.cursor++;if(!same(state.slots[index]?.deps,deps)){const old=state.slots[index];state.slots[index]={deps};state.effects.push(()=>{old?.cleanup?.();state.slots[index].cleanup=fn();});}};`,
    'react/jsx-runtime':`export const jsx=(type,props)=>{if(type==='provider')state.context=props.value;return null;};`,
    'react-native':`export const Platform={OS:'android'};export const AppState={get currentState(){return state.appState},addEventListener:(_event,fn)=>{state.listeners.add(fn);return {remove:()=>state.listeners.delete(fn)}}};export const Linking={openSettings:async()=>{state.settings++;if(state.settingsFailure)throw Error('Unavailable');}};`,
    '@react-native-async-storage/async-storage':`export default {getItem:async key=>state.saved.get(key)||null,setItem:async(key,value)=>{state.saved.set(key,value)}};`,
    'expo-constants':`export default {executionEnvironment:'standalone',expoConfig:{extra:{eas:{projectId:'fixture'}}}};`,
    'expo-crypto':`export const randomUUID=()=> 'a'.repeat(32);`,
    'expo-router':`export const router={push:()=>{}};export const useRootNavigationState=()=>({key:'root'});`,
    './state':`const api={config:async()=>({indexedFeedEnabled:true})},getPush=async()=>state.previous,setPush=async registration=>{state.previous=registration;state.enabled=registration.enabled;state.registrations.push(registration);state.dirty=true};export const useApp=()=>({api,ready:true,account:{session:state.fid?{fid:state.fid}:null,pushEnabled:state.enabled},getPush,setPush});`,
    './haptics':`export const feedback=()=>{};`,
    'expo-notifications':`export const AndroidImportance={HIGH:4},DEFAULT_ACTION_IDENTIFIER='default';export const setNotificationChannelAsync=async()=>{};export const getPermissionsAsync=async()=>state.permission;export const requestPermissionsAsync=async()=>{state.prompts++;state.permission=state.nextPermission;return state.permission;};export const getExpoPushTokenAsync=async()=>({data:'ExpoPushToken[fixture]'});export const dismissAllNotificationsAsync=async()=>{};export const addPushTokenListener=()=>({remove(){}});export const addNotificationResponseReceivedListener=()=>({remove(){}});export const setNotificationHandler=()=>{};export const getLastNotificationResponse=()=>null;`,
  };
  const bundle=await build({entryPoints:[resolve('src/lib/push-state.tsx')],bundle:true,platform:'node',format:'cjs',jsx:'automatic',write:false,logLevel:'silent',plugins:[{name:'push-adapters',setup(b){b.onResolve({filter:/.*/},args=>args.path in mocks?{path:args.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}));}}]});
  const module={exports:{} as {PushProvider:(props:{children:null})=>null}};
  runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,state,URL,TextEncoder,TextDecoder,console});
  async function flush(){
    for(let count=0;count<30;count++){
      if(count===0||state.dirty){state.dirty=false;state.cursor=0;state.effects=[];module.exports.PushProvider({children:null});for(const effect of state.effects)effect();}
      await new Promise(resolve=>setImmediate(resolve));
    }
    assert.equal(state.dirty,false,'push state should settle');
  }
  await flush();
  return {state,flush,push:()=>state.context,appState:async(value:string)=>{state.appState=value;for(const listener of state.listeners)listener(value);await flush();}};
}

test('tapping enable requests permission again when Android allows and registers push',async()=>{
  const h=await harness({...denied,canAskAgain:true});h.push().enable();await h.flush();
  assert.equal(h.state.prompts,1);assert.equal(h.state.settings,0);assert.equal(h.state.registrations.length,1);assert.equal(h.push().enabled,true);
});
test('blocked permission opens phone settings and registers push after permission is granted there',async()=>{
  const h=await harness(denied);h.push().enable();await h.flush();
  assert.equal(h.state.settings,1);assert.equal(h.state.prompts,0);assert.equal(h.state.registrations.length,0);
  await h.appState('background');h.state.permission=granted;await h.appState('active');
  assert.equal(h.state.registrations.length,1);assert.equal(h.push().enabled,true);assert.equal(h.state.prompts,0);
});
test('returning with permission still blocked does not reopen settings or request permission',async()=>{
  const h=await harness(denied);h.push().enable();await h.flush();await h.appState('background');await h.appState('active');
  assert.equal(h.state.settings,1);assert.equal(h.state.prompts,0);assert.equal(h.state.registrations.length,0);assert.equal(h.push().enabled,false);
});
test('disabled app preferences stay off automatically and can be re-enabled explicitly',async()=>{
  const h=await harness(granted);h.state.previous={installationId:'a'.repeat(32),token:'ExpoPushToken[fixture]',enabled:false};
  h.push().requestOnOpen();await h.flush();assert.equal(h.state.registrations.length,0);
  h.push().enable();await h.flush();assert.equal(h.push().enabled,true);assert.equal(h.state.prompts,0);assert.equal(h.state.settings,0);
});
test('signing out while in phone settings prevents registration for the previous account',async()=>{
  const h=await harness(denied);h.push().enable();await h.flush();await h.appState('background');h.state.fid=0;await h.flush();h.state.permission=granted;await h.appState('active');
  assert.equal(h.state.registrations.length,0);assert.equal(h.state.prompts,0);
});
