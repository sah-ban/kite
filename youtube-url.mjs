export function youtubeVideo(value) {
  if(typeof value!=='string')return;
  try{
    const url=new URL(value),host=url.hostname.toLowerCase();
    if(!['https:','http:'].includes(url.protocol)||url.username||url.password||(url.port&&!['80','443'].includes(url.port)))return;
    const id=host==='youtu.be'?url.pathname.match(/^\/([^/]+)\/?$/)?.[1]
      :['youtube.com','www.youtube.com','m.youtube.com','youtube-nocookie.com','www.youtube-nocookie.com'].includes(host)
        ?url.pathname==='/watch'?url.searchParams.get('v'):url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/)?.[1]:undefined;
    if(!id||!/^[a-zA-Z0-9_-]{11}$/.test(id))return;
    return {id,url:url.href,image:`https://i.ytimg.com/vi/${id}/hqdefault.jpg`};
  }catch{return;}
}
