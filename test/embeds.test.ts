import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
// @ts-expect-error Shared server middleware is JavaScript.
import { embedPreviews, isPublicAddress, loadDocument, parseMetadata, publicDestination } from '../embeds.mjs';
import { classifyEmbed, embedURL } from '../src/lib/embeds';
// @ts-expect-error Shared URL helper is JavaScript.
import {youtubeVideo} from '../youtube-url.mjs';

const publicLookup=async()=>[{address:'93.184.216.34',family:4}];
type Route={status?:number;type?:string;body?:string;location?:string};
function transport(route:(url:URL,options:any)=>Route) {
  const calls:{url:URL;options:any;response?:PassThrough}[]=[];
  const request=(url:URL,options:any,callback:(res:any)=>void)=>{
    const record:{url:URL;options:any;response?:PassThrough}={url,options};calls.push(record);
    const req=new EventEmitter() as any;
    req.destroy=()=>{};
    req.end=()=>queueMicrotask(()=>{
      const item=route(url,options),response=new PassThrough() as any;record.response=response;
      response.statusCode=item.status||200;response.headers={'content-type':item.type||'text/html',...(item.location?{location:item.location}:{})};
      callback(response);if(!response.destroyed)response.end(item.body||'<head><title>Preview</title></head>');
    });return req;
  };return {request,calls};
}
async function call(middleware:any,url:string,method='GET') {
  const req={url:'/api/embed?'+new URLSearchParams({url}),method,socket:{remoteAddress:'127.0.0.1'},headers:{cookie:'kite_session=do-not-forward',authorization:'do-not-forward'}};
  const res={statusCode:200,headers:{} as Record<string,string>,body:'',setHeader(key:string,value:string){this.headers[key]=value;},end(value:string){this.body=value;}};
  await middleware(req,res,()=>assert.fail('Unexpected middleware fallthrough'));
  return {status:res.statusCode,body:JSON.parse(res.body)};
}
test('media classification handles signed URLs, extensionless images, HLS, and supported video providers',()=>{
  assert.equal(classifyEmbed('https://cdn.example/picture.JPG?signature=abc')?.kind,'image');
  assert.equal(classifyEmbed('https://cdn.example/movie.mp4?token=abc')?.kind,'video');
  assert.equal(classifyEmbed('https://stream.example/video/index.m3u8')?.kind,'video');
  assert.equal(classifyEmbed('https://imagedelivery.net/account/image/public')?.kind,'image');
  assert.deepEqual(classifyEmbed('https://youtu.be/dQw4w9WgXcQ'),{kind:'youtube',url:'https://youtu.be/dQw4w9WgXcQ',id:'dQw4w9WgXcQ'});
  assert.equal(classifyEmbed('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ')?.kind,'link');
  assert.equal(classifyEmbed('https://vimeo.com/1234567')?.kind,'vimeo');
  assert.equal(embedURL('javascript:alert(1)'),undefined);assert.equal(embedURL('https://user:password@example.com'),undefined);
});
test('preview destinations reject private, local, special, and mapped addresses',async()=>{
  for(const ip of ['127.0.0.1','10.1.2.3','172.18.0.1','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','224.0.0.1','::1','fc00::1','fe80::1','::ffff:127.0.0.1','2002:7f00:1::','2001:db8::1'])assert.equal(isPublicAddress(ip),false,ip);
  assert.equal(isPublicAddress('93.184.216.34'),true);assert.equal(isPublicAddress('2606:4700::1111'),true);
  for(const url of ['http://localhost','http://127.1','http://2130706433','http://[::ffff:127.0.0.1]','http://169.254.169.254/latest/meta-data','https://example.com:3381','file:///etc/passwd','https://user:secret@example.com'])await assert.rejects(publicDestination(url,publicLookup));
  await assert.rejects(publicDestination('https://mixed.example',async()=>[{address:'93.184.216.34',family:4},{address:'127.0.0.1',family:4}]));
});
test('YouTube URLs accept video formats and reject lookalike hosts and unsafe inputs',()=>{
  const id='dQw4w9WgXcQ';
  for(const url of [`https://youtu.be/${id}?si=share`,`https://www.youtube.com/watch?v=${id}&t=12`,`https://m.youtube.com/shorts/${id}`,`https://youtube.com/live/${id}`,`https://www.youtube-nocookie.com/embed/${id}`]){
    assert.equal(youtubeVideo(url)?.id,id);assert.equal(youtubeVideo(url)?.image,`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  }
  for(const url of [`https://youtube.com.evil.example/watch?v=${id}`,`https://evil.example/shorts/${id}`,`https://user:pass@youtube.com/watch?v=${id}`,`https://youtube.com:3381/watch?v=${id}`,`https://youtube.com/channel/${id}`,'https://youtu.be/invalid','javascript:alert(1)'])assert.equal(youtubeVideo(url),undefined);
});
test('YouTube previews use bounded public oEmbed metadata and keep the original video link',async()=>{
  const id='dQw4w9WgXcQ',url=`https://youtu.be/${id}?t=42`;
  const t=transport(endpoint=>{
    assert.equal(endpoint.hostname,'www.youtube.com');assert.equal(endpoint.pathname,'/oembed');
    assert.equal(endpoint.searchParams.get('url'),`https://www.youtube.com/watch?v=${id}`);
    return {type:'application/json',body:JSON.stringify({title:'A video title',html:'<iframe>ignored</iframe>'})};
  });
  const middleware=embedPreviews({request:t.request,lookup:publicLookup});
  const result=await call(middleware,url);
  assert.equal(result.status,200);assert.equal(result.body.kind,'link');assert.equal(result.body.url,url);
  assert.equal(result.body.title,'A video title');assert.equal(result.body.image,`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
  assert.equal(result.body.html,undefined);assert.equal(t.calls[0].options.headers.Accept,'application/json');
  await call(middleware,url);assert.equal(t.calls.length,1);
});
test('YouTube metadata failures and private redirects retain a safe thumbnail fallback',async()=>{
  for(const route of [{status:403},{body:'invalid',type:'application/json'},{status:302,location:'http://169.254.169.254/private'}]){
    const t=transport(()=>route),result=await call(embedPreviews({request:t.request,lookup:publicLookup}),'https://youtube.com/shorts/dQw4w9WgXcQ');
    assert.equal(result.status,200);assert.equal(result.body.title,'YouTube video');assert.equal(result.body.image,'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
    assert.equal(t.calls.length,1);
  }
});
test('validated DNS is pinned to the actual connection and no caller credentials are forwarded',async()=>{
  const t=transport(()=>({}));let lookups=0;
  const middleware=embedPreviews({request:t.request,lookup:async()=>{lookups++;return lookups===1?await publicLookup():[{address:'127.0.0.1',family:4}];}});
  assert.equal((await call(middleware,'https://public.example/article')).status,200);
  let pinned:any;t.calls[0].options.lookup('public.example',{},(_error:any,address:string,family:number)=>{pinned={address,family};});
  assert.deepEqual(pinned,{address:'93.184.216.34',family:4});assert.equal(lookups,1);
  assert.equal(t.calls[0].options.headers.cookie,undefined);assert.equal(t.calls[0].options.headers.authorization,undefined);
});
test('redirects are revalidated and cannot reach internal services',async()=>{
  const t=transport(()=>({status:302,location:'http://169.254.169.254/latest/meta-data'}));
  await assert.rejects(loadDocument('https://public.example/start',{request:t.request,lookup:publicLookup}));assert.equal(t.calls.length,1);
  const loop=transport(()=>({status:302,location:'/again'}));
  await assert.rejects(loadDocument('https://public.example/start',{request:loop.request,lookup:publicLookup}),/redirects/);assert.equal(loop.calls.length,4);
});
test('metadata decodes entities and resolves relative assets without missing-image placeholders',()=>{
  const metadata=parseMetadata(`<html><head><title>Fallback &amp; title</title><meta content="A &quot;quoted&quot; title" property="og:title"><meta name='description' content='Description &amp; details'><meta property="og:image" content="/cover.png"><meta property="og:video" content="/clip.mp4"><meta property="og:video:type" content="video/mp4"></head></html>`,'https://public.example/article');
  assert.equal(metadata.title,'A "quoted" title');assert.equal(metadata.description,'Description & details');assert.equal(metadata.image,'https://public.example/cover.png');assert.equal(metadata.video,'https://public.example/clip.mp4');
  const empty=parseMetadata('<head><title>Just a title</title></head>','https://public.example/article');assert.equal(empty.image,undefined);assert.equal(empty.video,undefined);
  assert.equal(parseMetadata('<meta property="og:image" content="javascript:alert(1)">','https://public.example').image,undefined);
});
test('preview responses classify extensionless media, cache repeated URLs, and exclude private metadata assets',async()=>{
  const t=transport(url=>url.pathname==='/image'?{type:'image/webp'}:{body:'<head><title>Safe</title><meta property="og:image" content="http://10.0.0.1/private.png"></head>'});
  const middleware=embedPreviews({request:t.request,lookup:publicLookup});
  const first=await call(middleware,'https://public.example/image');assert.equal(first.body.kind,'image');assert.equal(first.status,200);assert.ok(t.calls[0].response!.destroyed);
  await call(middleware,'https://public.example/image');assert.equal(t.calls.length,1);
  const link=await call(middleware,'https://public.example/article');assert.equal(link.body.title,'Safe');assert.equal(link.body.image,undefined);
  assert.equal((await call(middleware,'https://public.example/article','POST')).status,405);
});
test('oversized preview documents fail without exposing upstream details',async()=>{
  const t=transport(()=>({body:'x'.repeat(513*1024)}));const middleware=embedPreviews({request:t.request,lookup:publicLookup});
  const result=await call(middleware,'https://public.example/huge');assert.equal(result.status,502);assert.equal(result.body.error,'Preview unavailable.');assert.ok(t.calls[0].response!.destroyed);
});

const miniappTag=(value:unknown,key='fc:miniapp')=>`<meta name="${key}" content='${JSON.stringify(value).replace(/&/g,'&amp;').replace(/'/g,'&#39;')}'>`;
const appEmbed={version:'1',imageUrl:'https://public.example/miniapp.png',button:{title:'Play & explore',action:{type:'launch_miniapp',url:'https://public.example/play?id=42',name:'Example App'}}};
test('miniapp tags decode JSON, preserve target pages and merge referral parameters',()=>{
  const meta=parseMetadata(miniappTag(appEmbed),'https://public.example/share?ref=alice&id=wrong');
  assert.deepEqual(meta.miniapp,{imageUrl:appEmbed.imageUrl,buttonTitle:'Play & explore',url:'https://public.example/play?id=42&ref=alice',name:'Example App'});
  const withoutURL={...appEmbed,button:{...appEmbed.button,action:{type:'launch_miniapp'}}};
  assert.equal(parseMetadata(miniappTag(withoutURL),'https://public.example/share?ref=alice').miniapp.url,'https://public.example/share?ref=alice');
  const legacy={...appEmbed,version:'next',button:{...appEmbed.button,action:{...appEmbed.button.action,type:'launch_frame'}}};
  assert.equal(parseMetadata(miniappTag(legacy,'fc:frame'),'https://public.example').miniapp.buttonTitle,appEmbed.button.title);
  assert.equal(parseMetadata(miniappTag(appEmbed)+miniappTag(legacy,'fc:frame'),'https://public.example').miniapp.url,appEmbed.button.action.url);
});
test('malformed, unsafe and unsupported frame metadata stays a link',()=>{
  for(const raw of ['not JSON','null','"vNext"',JSON.stringify({...appEmbed,version:'2'}),JSON.stringify({...appEmbed,imageUrl:'javascript:alert(1)'}),JSON.stringify({...appEmbed,button:{title:'x',action:{type:'post',url:'https://public.example'}}}),JSON.stringify({...appEmbed,button:{title:'x',action:{type:'launch_miniapp',url:'https://user:pass@public.example'}}})]){
    assert.equal(parseMetadata(`<meta property="fc:miniapp" content='${raw}'><title>Fallback</title>`,'https://public.example').miniapp,undefined);
  }
  assert.equal(parseMetadata('<meta name="fc:frame" content="vNext"><meta name="fc:frame:image" content="https://public.example/frame.png">','https://public.example').miniapp,undefined);
});
test('fc:miniapp accepts next-version metadata from generated apps',async()=>{
  const url='https://public.example/?token=114&name=Poland&share=true&personalize=true';
  const app={version:'next',imageUrl:'https://public.example/api/share/image/farcaster?token=114&name=Poland',button:{title:'Collect Flags',action:{type:'launch_miniapp',name:'All The Flags Alone',url}}};
  const encoded=JSON.stringify(app).replace(/&/g,'&amp;').replace(/"/g,'&quot;');
  const t=transport(()=>({body:`<head><meta name="fc:miniapp" content="${encoded}"/><meta property="og:image" content="https://public.example/ordinary.png"></head>`}));
  const result=await call(embedPreviews({request:t.request,lookup:publicLookup}),url);
  assert.equal(result.status,200);assert.equal(result.body.miniapp.buttonTitle,'Collect Flags');assert.equal(result.body.miniapp.imageUrl,app.imageUrl);assert.equal(result.body.miniapp.url,url);assert.equal(result.body.miniapp.name,'All The Flags Alone');
});
test('HTML-only preview mode receives metadata in the head from streaming sites',async()=>{
  const t=transport((_url,options)=>({body:/Twitterbot/.test(options.headers['User-Agent'])?`<head><title>Live View</title>${miniappTag({...appEmbed,button:{...appEmbed.button,title:'Open Live View'}})}</head>`:'<head><meta name="viewport" content="width=device-width"></head>'}));
  const result=await call(embedPreviews({request:t.request,lookup:publicLookup}),'https://public.example/live-view?share=42');
  assert.equal(result.status,200);assert.equal(result.body.title,'Live View');assert.equal(result.body.miniapp.buttonTitle,'Open Live View');assert.ok(t.calls[0].response!.destroyed);
});
test('miniapp previews take precedence over OG video, validate destinations and retain safe fallbacks',async()=>{
  const t=transport(url=>({body:`<head><title>Ordinary preview</title><meta property="og:image" content="https://public.example/fallback.png"><meta property="og:video" content="https://public.example/movie.mp4">${miniappTag(url.pathname==='/private'?{...appEmbed,imageUrl:'http://127.0.0.1/private.png'}:appEmbed)}</head>`}));
  const middleware=embedPreviews({request:t.request,lookup:publicLookup});
  const app=await call(middleware,'https://public.example/share');assert.equal(app.body.kind,'link');assert.equal(app.body.miniapp.buttonTitle,appEmbed.button.title);assert.equal(app.body.url,'https://public.example/share');
  const fallback=await call(middleware,'https://public.example/private');assert.equal(fallback.body.miniapp,undefined);assert.equal(fallback.body.kind,'video');
  const privateAsset=transport(()=>({body:miniappTag({...appEmbed,imageUrl:'https://private.example/image.png'})}));
  const result=await call(embedPreviews({request:privateAsset.request,lookup:async(host:string)=>host==='private.example'?[{address:'10.0.0.1',family:4}]:publicLookup()}),'https://public.example/share');
  assert.equal(result.body.miniapp,undefined);assert.equal(result.body.kind,'link');
});
test('X post previews fetch bounded public JSON and keep the ordinary link response contract',async()=>{
  const id='463440424141459456';
  const t=transport(url=>{
    assert.equal(url.hostname,'cdn.syndication.twimg.com');assert.equal(url.searchParams.get('id'),id);
    return {type:'application/json',body:JSON.stringify({id_str:id,text:'A public post',created_at:'2014-05-05T22:09:42.000Z',user:{screen_name:'Interior',name:'Interior'},mediaDetails:[{type:'photo',media_url_https:'https://pbs.twimg.com/media/photo.jpg'}]})};
  });
  const middleware=embedPreviews({request:t.request,lookup:publicLookup});
  const result=await call(middleware,'https://x.com/Interior/status/'+id);assert.equal(result.status,200);assert.equal(result.body.kind,'link');assert.equal(result.body.tweet.text,'A public post');assert.equal(result.body.tweet.username,'Interior');assert.equal(result.body.image,'https://pbs.twimg.com/media/photo.jpg');
  assert.equal(t.calls[0].options.headers.Accept,'application/json');assert.equal(t.calls[0].options.headers.cookie,undefined);
  await call(middleware,'https://x.com/Interior/status/'+id);assert.equal(t.calls.length,1);
});
test('X embed redirects cannot fetch private services and fail to a usable post link',async()=>{
  const t=transport(()=>({status:302,location:'http://169.254.169.254/private'}));
  const result=await call(embedPreviews({request:t.request,lookup:publicLookup}),'https://x.com/Interior/status/463440424141459456');
  assert.equal(result.status,200);assert.equal(result.body.tweet.unavailable,true);assert.ok(t.calls.every(call=>['cdn.syndication.twimg.com','publish.twitter.com'].includes(call.url.hostname)));assert.equal(t.calls.length,2);
});
