import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {runInNewContext} from 'node:vm';
import {build} from 'esbuild';
import {installRandomValues} from '../src/lib/install-crypto';

test('Farcaster cold-starts in a native-like runtime after secure randomness is initialized',async()=>{
  const require=createRequire(resolve('package.json'));
  const result=await build({entryPoints:[resolve('src/lib/cast-sdk.ts')],bundle:true,platform:'browser',conditions:['react-native','browser'],format:'iife',globalName:'Farcaster',target:'es2022',write:false,logLevel:'silent',plugins:[{name:'native-faker-locale',setup(builder){builder.onResolve({filter:/^@faker-js\/faker$/},()=>({path:require.resolve('@faker-js/faker/locale/en')}));}}]});
  const source=result.outputFiles[0].text;
  const runtime=()=>({TextEncoder,TextDecoder,URL,URLSearchParams,AbortController,Uint8Array,Uint16Array,Uint32Array,Int8Array,Int16Array,Int32Array,ArrayBuffer,DataView,setTimeout,clearTimeout});
  const uninitialized=runtime();runInNewContext(source,uninitialized,{timeout:10000});
  await assert.rejects(runInNewContext('Farcaster.castSdk()',uninitialized),/crypto.getRandomValues must be defined/);
  const native=runtime();
  installRandomValues(native as typeof native&{crypto?:object},webcrypto.getRandomValues.bind(webcrypto));
  runInNewContext(source,native,{timeout:10000});
  const sdk=await runInNewContext('Farcaster.castSdk()',native);
  assert.equal(typeof sdk.makeReactionAdd,'function');assert.equal(typeof sdk.makeCastAdd,'function');
  // Node's Buffer global must not mask native signing failures in this test.
  const signer=new sdk.NobleEd25519Signer(new Uint8Array(32).fill(1));
  for(const [make,type] of [[sdk.makeLinkAdd,sdk.MessageType.LINK_ADD],[sdk.makeLinkRemove,sdk.MessageType.LINK_REMOVE]] as const){
    const result=await make({type:'follow',targetFid:37},{fid:545039,network:sdk.FarcasterNetwork.MAINNET},signer);
    assert.ok(result.isOk());
    const message=sdk.Message.decode(sdk.Message.encode(result.value).finish());
    assert.equal(message.data?.type,type);assert.equal(message.data?.fid,545039);
    assert.equal(message.data?.linkBody?.targetFid,37);
    assert.ok((await sdk.validations.validateMessage(message)).isOk());
  }
});

test('crypto initialization preserves an existing provider and unrelated crypto APIs',()=>{
  const existing=()=>new Uint8Array(),subtle={};const scope={crypto:{getRandomValues:existing,subtle}};
  installRandomValues(scope,()=>{throw Error('Must not replace native crypto');});assert.equal(scope.crypto.getRandomValues,existing);assert.equal(scope.crypto.subtle,subtle);
  const partial:{crypto:{subtle:object;getRandomValues?:unknown}}={crypto:{subtle}};const fill=webcrypto.getRandomValues.bind(webcrypto);installRandomValues(partial,fill);assert.equal(partial.crypto.getRandomValues,fill);assert.equal(partial.crypto.subtle,subtle);
});
