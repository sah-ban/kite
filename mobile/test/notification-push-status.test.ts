import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';

test('Notifications header shows an actionable Off badge only when push is available and disabled',async()=>{
  const state={signedIn:true,accountBusy:false,supported:true,enabled:false,busy:false,enables:0,searches:0};
  const mocks:Record<string,string>={
    'react/jsx-runtime':`export const jsx=(type,props)=>({type,props});export const jsxs=jsx;`,
    'react-native':`export const View='view',Text='text',ActivityIndicator='spinner',Animated={View:'header'};`,
    'expo-image':`export const Image='image';`,
    './HapticControls':`export const HapticPressable='button';`,
    './ui':`export const Icon='icon';`,
    './AccountButton':`export const AccountButton='account';`,
    '../lib/state':`export const useApp=()=>({account:{session:state.signedIn?{fid:37}:null},accountBusy:state.accountBusy,colors:{}});`,
    '../lib/push-state':`export const usePush=()=>({...state,enable:()=>{state.enables++}});`,
  };
  const bundle=await build({stdin:{contents:`export {NotificationPushStatus} from './src/components/NotificationPushStatus';export {ScrollHeader} from './src/components/ScrollHeader';`,resolveDir:resolve('.'),loader:'ts'},bundle:true,platform:'node',format:'cjs',jsx:'automatic',loader:{'.png':'dataurl'},write:false,logLevel:'silent',plugins:[{name:'header-adapters',setup(b){b.onResolve({filter:/.*/},args=>args.path in mocks?{path:args.path,namespace:'mock'}:undefined);b.onLoad({filter:/.*/,namespace:'mock'},args=>({contents:mocks[args.path],loader:'js'}));}}]});
  const module={exports:{} as {NotificationPushStatus:()=>any;ScrollHeader:(props:any)=>any}};
  runInNewContext(bundle.outputFiles[0].text,{module,exports:module.exports,state});
  const badge=module.exports.NotificationPushStatus();assert.equal(badge.type,'button');assert.equal(badge.props.accessibilityLabel,'Push notifications are off');assert.equal(badge.props.style({pressed:false}).height,44);
  badge.props.onPress();assert.equal(state.enables,1);
  const header=module.exports.ScrollHeader({title:'Notifications',hidden:false,headerY:0,testID:'notifications-header',rightAction:badge});
  assert.equal(header.props.children[2].props.children,badge,'badge sits after the centered title');
  state.accountBusy=true;assert.equal(module.exports.NotificationPushStatus().props.disabled,true);state.accountBusy=false;
  state.busy=true;assert.equal(module.exports.NotificationPushStatus().props.children.type,'spinner');state.busy=false;
  state.enabled=true;assert.equal(module.exports.NotificationPushStatus(),null);state.enabled=false;
  state.signedIn=false;assert.equal(module.exports.NotificationPushStatus(),null);state.signedIn=true;
  state.supported=false;assert.equal(module.exports.NotificationPushStatus(),null);
  const home=module.exports.ScrollHeader({title:'Kite',hidden:false,headerY:0,testID:'home-header',onSearch:()=>state.searches++});home.props.children[2].props.onPress();assert.equal(state.searches,1,'Home search remains available');
});
