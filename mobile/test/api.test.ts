import test from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from '../src/lib/api';
import {normalizeServer,parseSearch,mergeCasts,type Cast} from '../src/lib/model';
import {CONNECTION_UNAVAILABLE,CONNECTION_TIMEOUT,connectionNotice} from '../src/lib/connection-errors';

const hash='0x572549b948717ab9302a492c197121b0b844e7c8';
const cast:Cast={hash,signer:'public-key',data:{fid:1059075,timestamp:100,castAddBody:{text:'Hello Kite',mentions:[],mentionsPositions:[],embeds:[]}}};

test('embed previews are shared across rows without one cancelled row poisoning the cache',async()=>{
  let calls=0,finish!:(response:Response)=>void;
  const api=createApi('https://kite.example',async()=>{calls++;return new Promise<Response>(resolve=>finish=resolve);});
  const a=new AbortController(),b=new AbortController(),url='https://example.com/preview';
  const first=api.embed(url,a.signal),second=api.embed(url,b.signal);
  await Promise.resolve();a.abort();await assert.rejects(first);finish(json({kind:'link',url,title:'Cached preview'}));
  assert.equal((await second).title,'Cached preview');assert.equal((await api.embed(url)).title,'Cached preview');assert.equal(calls,1);
});
const json=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});

test('YouTube embeds retain thumbnails when the server lacks metadata or returns an error',async()=>{
  const url='https://youtu.be/dQw4w9WgXcQ?si=share',image='https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg';
  for(const response of [()=>json({kind:'link',url,title:'A video'}),()=>json({},502),()=>{throw new TypeError('Network request failed');}]){
    let calls=0;const api=createApi('https://kite.example',async()=>{calls++;return response();});
    const preview=await api.embed(url);assert.equal(preview.kind,'link');assert.equal(preview.url,url);assert.equal(preview.image,image);
    assert.equal((await api.embed(url)).image,image);assert.equal(calls,1);
  }
  const api=createApi('https://kite.example',async()=>json({kind:'link',url,title:'Video',image:'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg'}));
  assert.equal((await api.embed(url)).image,'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg');
  const ordinary=createApi('https://kite.example',async()=>json({},502));
  await assert.rejects(ordinary.embed('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'));
});

test('native DNS and fetch failures use safe connection copy across reads and account/write requests',async()=>{
  const raw='fetch failed: java.net.UnknownHostException: Unable to resolve host "kite.sahban.dev": No address associated with hostname';
  const api=createApi('https://kite.example',async()=>{throw new Error(raw);});
  for(const operation of [()=>api.publicFeed(),()=>api.accountPost('approval',{}),()=>api.submit(new Uint8Array([1])),()=>api.approvalStatus('test'),()=>api.uploadImage(Uint8Array.from([255,216,255,1]))]){
    await assert.rejects(operation(),error=>error instanceof Error&&error.message===CONNECTION_UNAVAILABLE);
  }
  assert.deepEqual(connectionNotice(raw),{title:'Can’t connect right now',message:CONNECTION_UNAVAILABLE,icon:'wifi-off'});
  assert.equal(connectionNotice(CONNECTION_TIMEOUT)?.title,'Taking longer than expected');
  assert.equal(connectionNotice('This item is unavailable or has been removed.'),undefined);
});
test('network TypeErrors are sanitized while server errors remain distinct',async()=>{
  const offline=createApi('https://kite.example',async()=>{throw new TypeError('Network request failed');});
  await assert.rejects(offline.publicFeed(),error=>error instanceof Error&&error.message===CONNECTION_UNAVAILABLE);
  const failed=createApi('https://kite.example',async()=>json({},503));
  await assert.rejects(failed.publicFeed(),error=>error instanceof Error&&connectionNotice(error.message)===undefined);
});

test('follow status distinguishes missing links from unavailable or malformed data',async()=>{
  const api=createApi('https://kite.example',async()=>json({data:{type:'MESSAGE_TYPE_LINK_ADD',fid:1,linkBody:{type:'follow',targetFid:37}}}));assert.equal(await api.isFollowing(1,37),true);
  const missing=createApi('https://kite.example',async()=>json({error_detail:'status: NotFound, link not found'},400));assert.equal(await missing.isFollowing(1,37),false);
  const failed=createApi('https://kite.example',async()=>json({},503));await assert.rejects(failed.isFollowing(1,37));
  const wrong=createApi('https://kite.example',async()=>json({data:{fid:1,type:5,linkBody:{type:'follow',targetFid:38}}}));await assert.rejects(wrong.isFollowing(1,37));
});
test('accepted profile changes update cached profile reads without another node request',async()=>{
  let calls=0;const api=createApi('https://kite.example',async()=>{calls++;return json({messages:[{data:{userDataBody:{type:2,value:'Before'}}}]});});
  await api.profile(1);api.rememberProfile(1,{name:'After',avatar:'https://example.com/pfp.gif'});const updated=await api.profile(1);assert.equal(updated.name,'After');assert.equal(updated.avatar,'https://example.com/pfp.gif');assert.equal(calls,1);
});

test('server configuration accepts only credential-free HTTPS origins',()=>{
  assert.equal(normalizeServer(' https://kite.example/ '),'https://kite.example');
  for(const value of ['http://kite.example','file:///tmp/key','https://user:pass@kite.example','https://kite.example/api','https://kite.example/?token=private','https://kite.example/#private']) assert.throws(()=>normalizeServer(value));
});
test('search resolves FIDs, usernames and full Kite/Farcaster cast links',()=>{
  assert.deepEqual(parseSearch('@kiteapp'),{kind:'profile',value:'kiteapp'});
  assert.deepEqual(parseSearch('https://farcaster.xyz/~/profiles/268438'),{kind:'profile',value:'268438'});
  assert.deepEqual(parseSearch(`https://kite.sahban.dev/cast/1059075/${hash}`),{kind:'cast',author:'1059075',hash});
  assert.deepEqual(parseSearch('https://farcaster.xyz/balajis.eth/0x50184b62'),{kind:'cast',author:'balajis.eth',hash:'0x50184b62'});
  for(const value of ['0','-1','https://evil.example/37','javascript:alert(1)','https://farcaster.xyz@evil.example/37','https://farcaster.xyz:9999/37']) assert.throws(()=>parseSearch(value));
});
test('feed requests use the selected gateway, preserve cursors and discard removed/malformed messages',async()=>{
  const urls:URL[]=[];
  const api=createApi('https://kite.example',async(input,init)=>{
    urls.push(new URL(String(input)));assert.equal(init?.credentials,'omit');assert.equal(init?.redirect,'error');assert.ok(init?.signal);
    return json({messages:[cast,cast,{hash,data:{fid:1,castRemoveBody:{}}},{hash:'bad'}],nextPageToken:'opaque+/='});
  });
  const first=await api.publicFeed();assert.equal(first.items.length,1);
  await api.publicFeed(first.next);
  assert.equal(urls[1].origin,'https://kite.example');assert.equal(urls[1].pathname,'/api/feed/public');assert.equal(urls[1].searchParams.get('cursor'),'opaque+/=');
  assert.equal(mergeCasts(first.items,[cast]).length,1);
});
test('Following requests use the connected viewer and preserve the feed cursor',async()=>{
  const urls:URL[]=[];
  const api=createApi('https://kite.example',async input=>{urls.push(new URL(String(input)));return json({messages:[cast],nextPageToken:'following+/='});});
  const first=await api.followingFeed(37);assert.deepEqual(first.items,[cast]);
  await api.followingFeed(37,first.next);
  assert.equal(urls[0].pathname,'/api/feed/following');assert.equal(urls[0].searchParams.get('fid'),'37');assert.equal(urls[0].searchParams.get('order'),'newest');assert.equal(urls[1].searchParams.get('cursor'),'following+/=');
  await assert.rejects(api.followingFeed(0),/Sign in/);assert.equal(urls.length,2);
});
test('full cast lookup validates the returned author and hash',async()=>{
  const api=createApi('https://kite.example',async()=>json(cast));
  assert.deepEqual(await api.resolveCast('1059075',hash),cast);
  await assert.rejects(api.resolveCast('37',hash),/requested cast/);
});
test('profiles coalesce requests and a failed lookup can be retried',async()=>{
  let calls=0;
  const api=createApi('https://kite.example',async()=>{
    calls++;if(calls===1)return json({},502);
    return json({messages:[{data:{userDataBody:{type:6,value:'kiteapp'}}},{data:{userDataBody:{type:'USER_DATA_TYPE_DISPLAY',value:'Kite'}}}]});
  });
  await assert.rejects(api.profile(925685));
  const [a,b]=await Promise.all([api.profile(925685),api.profile(925685)]);
  assert.equal(calls,2);assert.deepEqual(a,b);assert.equal(a.name,'Kite');assert.equal(a.username,'kiteapp');
});
test('cast-not-found and server failures do not expose raw node diagnostics',async()=>{
  const missing=createApi('https://kite.example',async()=>json({error_detail:'status: NotFound, message: private internal URL'},400));
  await assert.rejects(missing.resolveCast('1059075',hash),error=>error instanceof Error&&error.message.includes('unavailable')&&!error.message.includes('private'));
  const failed=createApi('https://kite.example',async()=>json({error:'private server details'},500));
  await assert.rejects(failed.publicFeed(),error=>error instanceof Error&&!error.message.includes('private'));
});
test('replies and reactions are restricted to their requested target',async()=>{
  const reply:Cast={...cast,hash:'0x1746cf1f74735f808c28b8c34bf93d2ffab9a0f2',data:{...cast.data,castAddBody:{...cast.data.castAddBody,parentCastId:{fid:cast.data.fid,hash}}}};
  const api=createApi('https://kite.example',async input=>String(input).includes('castsByParent')?json({messages:[reply,cast]}):json({messages:[{data:{type:3,fid:37,reactionBody:{type:1,targetCastId:{fid:cast.data.fid,hash}}}},{data:{type:3,fid:38,reactionBody:{type:2,targetCastId:{fid:cast.data.fid,hash}}}},{data:{type:3,fid:39,reactionBody:{type:1,targetCastId:{fid:999,hash}}}}]}));
  assert.deepEqual((await api.replies(cast)).items,[reply]);assert.deepEqual((await api.reactions(cast,'likes')).items,[37]);
});
test('caller cancellation aborts the in-flight gateway request',async()=>{
  const signal=new AbortController();
  const api=createApi('https://kite.example',async(_input,init)=>new Promise((_resolve,reject)=>{init?.signal?.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});}));
  const request=api.publicFeed('',signal.signal);signal.abort();await assert.rejects(request,/aborted/);
});

test('activity summaries coalesce duplicate reads, cache results and limit request concurrency',async()=>{
  let active=0,peak=0,calls=0;
  const api=createApi('https://kite.example',async()=>{
    calls++;active++;peak=Math.max(peak,active);
    await new Promise(resolve=>setTimeout(resolve,5));active--;
    return json({messages:[]});
  });
  const [first,duplicate]=await Promise.all([api.activity(cast),api.activity(cast),...Array.from({length:5},(_,index)=>api.activity({...cast,hash:'0x'+String(index+1).padStart(40,'0')}))]);
  assert.deepEqual(first,duplicate);assert.equal(calls,18);assert.ok(peak<=3);
  await api.activity(cast);assert.equal(calls,18);assert.deepEqual(first.likes,{items:[],next:''});
});
test('a failed reaction count stays unknown without hiding a successful count or its pagination',async()=>{
  const api=createApi('https://kite.example',async input=>new URL(String(input)).searchParams.get('reaction_type')==='Like'?json({messages:[{data:{fid:37,type:3,reactionBody:{type:1,targetCastId:{fid:cast.data.fid,hash}}}}],nextPageToken:'more-likes'}):json({},503));
  const result=await api.activity(cast);
  assert.deepEqual(result.likes,{items:[37],next:'more-likes'});assert.equal(result.recasts,null);
});

test('reply summaries count distinct direct replies and retain pagination',async()=>{
  const reply:Cast={...cast,hash:'0x1746cf1f74735f808c28b8c34bf93d2ffab9a0f2',data:{...cast.data,castAddBody:{...cast.data.castAddBody,parentCastId:{fid:cast.data.fid,hash}}}};
  let replyCalls=0;
  const api=createApi('https://kite.example',async input=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith('castsByParent')){replyCalls++;assert.equal(url.searchParams.get('pageSize'),'100');assert.equal(url.searchParams.get('fid'),String(cast.data.fid));assert.equal(url.searchParams.get('hash'),hash);return json({messages:[reply,reply,cast,{hash:'bad'}],nextPageToken:'more-replies'});}
    return json({messages:[]});
  });
  const [first,duplicate]=await Promise.all([api.activity(cast),api.activity(cast)]);
  assert.deepEqual(first.replies,{items:[reply],next:'more-replies'});assert.deepEqual(duplicate.replies,first.replies);assert.equal(replyCalls,1);
});
test('reply failures remain unknown while successful reaction counts and zero replies stay distinct',async()=>{
  const failed=createApi('https://kite.example',async input=>new URL(String(input)).pathname.endsWith('castsByParent')?json({},503):json({messages:[]}));
  const partial=await failed.activity(cast);assert.equal(partial.replies,null);assert.deepEqual(partial.likes,{items:[],next:''});assert.deepEqual(partial.recasts,{items:[],next:''});
  const empty=createApi('https://kite.example',async()=>json({messages:[]}));assert.deepEqual((await empty.activity(cast)).replies,{items:[],next:''});
});
test('exhausted shard cursors do not report more replies, reactions or feed pages',async()=>{
  const exhausted=Buffer.from(JSON.stringify([null,null])).toString('base64');
  const api=createApi('https://kite.example',async()=>json({messages:[],nextPageToken:exhausted}));
  const activity=await api.activity(cast);
  assert.equal(activity.replies?.next,'');assert.equal(activity.likes?.next,'');assert.equal(activity.recasts?.next,'');assert.equal((await api.publicFeed()).next,'');
});
test('active shard and opaque cursors remain available for pagination',async()=>{
  for(const cursor of [Buffer.from(JSON.stringify([null,'active-shard'])).toString('base64'),'opaque+/=',Buffer.from('[]').toString('base64')]){
    const api=createApi('https://kite.example',async()=>json({messages:[],nextPageToken:cursor}));
    const activity=await api.activity(cast);assert.equal(activity.replies?.next,cursor);assert.equal(activity.likes?.next,cursor);
  }
});

test('a freshly published signed cast opens locally without a read-after-submit lookup',async()=>{
  let calls=0;const api=createApi('https://kite.example',async()=>{calls++;throw Error('No node request expected');});api.rememberCast(cast);assert.deepEqual(await api.resolveCast(String(cast.data.fid),cast.hash),cast);assert.equal(calls,0);
});
test('native uploads use the web endpoint origin and image type, and GIF search accepts only validated media URLs',async()=>{
  const api=createApi('https://kite.example',async(input,init)=>{
    if(String(input).includes('/api/images/upload')){assert.equal((init?.headers as Record<string,string>).Origin,'https://kite.example');assert.equal((init?.headers as Record<string,string>)['Content-Type'],'image/jpeg');return json({url:'https://i.ibb.co/a/image.jpg'});}
    return json({items:[{id:'one',title:'Hello',url:'https://media.tenor.com/a/hello.gif',preview:'https://media.tenor.com/b/hello.gif'},{id:'bad',title:'Bad',url:'https://evil.example/a.gif',preview:'https://evil.example/b.gif'}],next:'cursor'});
  });
  assert.equal(await api.uploadImage(Uint8Array.from([255,216,255,1])),'https://i.ibb.co/a/image.jpg');assert.equal((await api.gifs('hello')).items.length,1);
});
