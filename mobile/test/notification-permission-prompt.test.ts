import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';

test('Notifications requests permission only for a focused signed-in account and waits for push restore',async()=>{
  const state={fid:undefined as number|undefined,focused:false,supported:true,busy:false,enabled:false,requests:0,attempted:{current:undefined},deps:undefined as unknown[]|undefined};
  const mocks:Record<string,string>={
    react:`export const useRef=()=>state.attempted;export const useEffect=(fn,deps)=>{if(!state.deps||deps.some((value,index)=>value!==state.deps[index])){state.deps=deps;fn();}};`,
    'expo-router':`export const useIsFocused=()=>state.focused;`,
    '../lib/state':`export const useApp=()=>({account:{session:state.fid?{fid:state.fid}:null}});`,
    '../lib/push-state':`const requestOnOpen=()=>{state.requests++};export const usePush=()=>({...state,requestOnOpen});`,
  };
  const bundle=await build({entryPoints:[resolve('src/components/NotificationPermissionPrompt.tsx')],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent',plugins:[{name:'permission-focus-adapters',setup(b){b.onResolve({filter:/.*/},args=>args.path in mocks?{path:args.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}));}}]});
  const module={exports:{} as {NotificationPermissionPrompt:()=>null}};
  runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,state});
  const render=()=>module.exports.NotificationPermissionPrompt();
  render();state.focused=true;render();assert.equal(state.requests,0,'guests never prompt');
  state.fid=37;state.busy=true;render();assert.equal(state.requests,0,'wait for restore');
  state.busy=false;render();assert.equal(state.requests,1);
  state.busy=true;render();state.busy=false;render();render();assert.equal(state.requests,1,'no focus/render loop');
  state.focused=false;render();state.focused=true;render();assert.equal(state.requests,2,'later visits can reconcile without repeating the OS prompt');
  state.fid=38;render();assert.equal(state.requests,3,'new account has its own visit');
  state.focused=false;render();state.enabled=true;state.focused=true;render();assert.equal(state.requests,3,'already enabled');
  state.enabled=false;state.supported=false;render();assert.equal(state.requests,3,'Expo Go and web do not prompt');
});
