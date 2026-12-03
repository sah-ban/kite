import {validPushRegistration} from '../push-proof.mjs';

export async function registerPush(pool,fid,key,registration){
  if(!validPushRegistration(registration))throw Object.assign(new Error('Invalid push registration.'),{status:400});
  const {installationId,token,enabled}=registration;
  const db=await pool.connect();
  try{
    await db.query('BEGIN');
    // Serialize token rotation, account switches and disabling one installation.
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))',[installationId]);
    if(!enabled){
      await db.query("UPDATE kite_push_devices SET enabled=false,generation=nextval('kite_push_generation'),updated_at=clock_timestamp() WHERE installation_id=$1 AND viewer_fid=$2 AND signer_key=$3",[installationId,fid,key]);
    }else{
      await db.query('DELETE FROM kite_push_devices WHERE token=$1 AND installation_id<>$2',[token,installationId]);
      await db.query(`INSERT INTO kite_push_devices(installation_id,token,viewer_fid,signer_key) VALUES($1,$2,$3,$4)
        ON CONFLICT(installation_id) DO UPDATE SET token=EXCLUDED.token,viewer_fid=EXCLUDED.viewer_fid,signer_key=EXCLUDED.signer_key,enabled=true,
        generation=CASE WHEN kite_push_devices.token<>EXCLUDED.token OR kite_push_devices.viewer_fid<>EXCLUDED.viewer_fid OR NOT kite_push_devices.enabled THEN nextval('kite_push_generation') ELSE kite_push_devices.generation END,
        enabled_at=CASE WHEN kite_push_devices.token<>EXCLUDED.token OR kite_push_devices.viewer_fid<>EXCLUDED.viewer_fid OR NOT kite_push_devices.enabled THEN clock_timestamp() ELSE kite_push_devices.enabled_at END,updated_at=clock_timestamp()`,[installationId,token,fid,key]);
    }
    await db.query('DELETE FROM kite_push_jobs j USING kite_push_devices d WHERE j.installation_id=d.installation_id AND d.installation_id=$1 AND (NOT d.enabled OR j.generation<>d.generation)',[installationId]);
    await db.query('COMMIT');
    return {registered:enabled,fid};
  }catch(error){await db.query('ROLLBACK');throw error;}finally{db.release();}
}
const messages={
  mention:['New mention','mentioned you','Someone mentioned you in a cast.'],
  reply:['New reply','replied to your cast','Someone replied to your cast.'],
  quote:['New quote','quoted your cast','Someone quoted your cast.'],
  like:['New like','liked your cast','Someone liked your cast.'],
  recast:['New recast','recast your cast','Someone recast your cast.'],
  follow:['New follower','followed you','Someone followed you.'],
};

function previewText(text,limit){
  if(typeof text!=='string')return '';
  const characters=Array.from(text.replace(/\s+/gu,' ').replace(/[\p{Cc}\p{Bidi_Control}]/gu,'').trim());
  return characters.length>limit?characters.slice(0,limit-1).join('').trimEnd()+'…':characters.join('');
}

function castExcerpt(body){
  if(typeof body?.text!=='string')return '';
  const text=Buffer.from(body.text),mentions=[];
  if(Array.isArray(body.mentions)&&Array.isArray(body.mentionsPositions)){
    for(const [index,fid] of body.mentions.slice(0,10).entries()){
      const offset=body.mentionsPositions[index];
      if(Number.isSafeInteger(fid)&&fid>0&&Number.isInteger(offset)&&offset>=0&&offset<=text.length&&(text[offset]&0xc0)!==0x80)mentions.push({fid,offset});
    }
  }
  let excerpt='',start=0;
  for(const {fid,offset} of mentions.sort((a,b)=>a.offset-b.offset)){
    excerpt+=text.toString('utf8',start,offset)+`@${fid}`;
    start=offset;
  }
  return previewText(excerpt+text.toString('utf8',start),180);
}

function imageUrl(value,direct=false){
  if(typeof value!=='string')return '';
  try{
    const url=new URL(value),host=url.hostname.replace(/\.$/,'');
    if(url.protocol!=='https:'||url.port||url.username||url.password||url.href.length>600||!host.includes('.')||!/[a-z]$/i.test(host)||/\.(?:localhost|local|internal)$/i.test(host))return '';
    if(direct&&!/\.(?:png|jpe?g|gif|webp)$/i.test(url.pathname))return '';
    return url.href;
  }catch{return '';}
}

export function pushMessage(row,actor,cast=row.cast){
  const [title,action,fallback]=messages[row.kind];
  // The installed Android app uses this kind for both cast routing and its bundled icon.
  const pushKind=row.kind==='quote'?'reply':row.kind;
  const handle=previewText(actor?.username,50);
  const name=previewText(actor?.name,50)||handle;
  const content=cast?.data?.castAddBody;
  const embeds=Array.isArray(content?.embeds)&&content.embeds.length?content.embeds.map(embed=>embed?.url):content?.embedsDeprecated;
  const castImage=Array.isArray(embeds)?embeds.map(url=>imageUrl(url,true)).find(Boolean):undefined;
  const image=castImage||imageUrl(actor?.avatar);
  const body=castExcerpt(content)||(castImage?'Photo attachment':row.kind==='follow'&&handle?`@${handle}`:fallback);
  return {
    to:row.token,title:name?`${name} ${action}`:title,body,sound:'default',channelId:'activity',ttl:3600,
    icon:`kite_notification_${pushKind}`,...(image?{richContent:{image}}:{}),
    data:{type:'kite.activity',viewerFid:Number(row.viewer_fid),notificationId:String(row.notification_id),kind:pushKind,actor:Number(row.actor_fid),...(row.target_hash?{target:{fid:Number(row.target_fid),hash:row.target_hash}}:{})},
  };
}

export function createPushDelivery(pool,{fetcher=fetch,read,accessToken='',signal,log=console.warn}={}){
  const profiles=new Map();
  async function actorProfile(fid){
    if(!read)return;
    const cached=profiles.get(fid);
    if(cached&&cached.expires>Date.now())return cached.value;
    const entry={expires:Infinity,value:undefined};
    entry.value=read('userDataByFid',{fid}).then(({messages})=>{
      const fields=new Map(messages.map(message=>[message.data?.userDataBody?.type,message.data?.userDataBody?.value]));
      entry.expires=Date.now()+300000;
      return {name:fields.get('USER_DATA_TYPE_DISPLAY')||fields.get(2),username:fields.get('USER_DATA_TYPE_USERNAME')||fields.get(6),avatar:fields.get('USER_DATA_TYPE_PFP')||fields.get(1)};
    }).catch(()=>{entry.expires=Date.now()+10000;});
    profiles.set(fid,entry);
    if(profiles.size>256)profiles.delete(profiles.keys().next().value);
    return entry.value;
  }
  async function previewCast(row){
    if(row.cast||!read||!row.target_hash)return row.cast;
    try{
      const cast=await read('castById',{fid:row.target_fid,hash:row.target_hash});
      if(Number(cast?.data?.fid)===Number(row.target_fid)&&cast.hash?.toLowerCase()===row.target_hash)return cast;
    }catch{/* Activity can still be delivered when preview content is unavailable. */}
  }
  async function post(endpoint,body){
    const response=await fetcher('https://exp.host/--/api/v2/push/'+endpoint,{method:'POST',headers:{'Content-Type':'application/json',...(accessToken?{Authorization:'Bearer '+accessToken}:{})},body:JSON.stringify(body),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(15000)]):AbortSignal.timeout(15000),redirect:'error'});
    if(!response.ok)throw new Error('Push provider unavailable ('+response.status+').');
    const value=await response.json();if(value.errors?.length||!value.data)throw new Error('Push provider rejected the request.');return value.data;
  }
  async function disable(row){
    await pool.query("UPDATE kite_push_devices SET enabled=false,generation=nextval('kite_push_generation') WHERE installation_id=$1 AND generation=$2",[row.installation_id,row.generation]);
  }
  async function finish(row){await pool.query('UPDATE kite_push_jobs SET finished_at=now() WHERE id=$1',[row.id]);}
  async function retry(row){
    await pool.query(`UPDATE kite_push_jobs SET attempts=attempts+1,ticket=NULL,sent_at=NULL,next_attempt_at=now()+($2::int*interval '1 second'),finished_at=CASE WHEN attempts>=5 THEN now() ELSE NULL END WHERE id=$1`,[row.id,Math.min(900,30*2**Number(row.attempts))]);
  }
  return async function deliver(){
    // One feed worker holds the database advisory lock. Keep sends outside stream transactions.
    await pool.query(`DELETE FROM kite_push_jobs j WHERE j.created_at<now()-interval '1 day' OR
      NOT EXISTS(SELECT 1 FROM kite_push_devices d WHERE d.installation_id=j.installation_id AND d.enabled AND d.generation=j.generation) OR
      (j.ticket IS NULL AND NOT EXISTS(SELECT 1 FROM kite_notifications n WHERE n.id=j.notification_id))`);
    const rows=(await pool.query(`SELECT j.*,d.token,n.viewer_fid,n.actor_fid,n.kind,n.target_fid,n.target_hash,COALESCE(n.payload,c.payload) AS cast FROM kite_push_jobs j
      JOIN kite_push_devices d ON d.installation_id=j.installation_id AND d.enabled AND d.generation=j.generation
      JOIN kite_notifications n ON n.id=j.notification_id
      LEFT JOIN kite_feed_casts c ON c.hash=n.target_hash AND c.author_fid=n.target_fid AND NOT c.deleted
      WHERE j.finished_at IS NULL AND j.ticket IS NULL AND j.next_attempt_at<=now() AND j.created_at>now()-interval '1 hour'
      ORDER BY j.id LIMIT 50`)).rows;
    async function send(row,actor,cast){
      try{
        const active=await pool.query('SELECT 1 FROM kite_push_devices d JOIN kite_notifications n ON n.id=$3 WHERE d.installation_id=$1 AND d.enabled AND d.generation=$2',[row.installation_id,row.generation,row.notification_id]);
        if(!active.rows.length){await finish(row);return;}
        const tickets=await post('send',[pushMessage(row,actor,cast)]),ticket=tickets[0];
        if(ticket?.status==='ok'&&typeof ticket.id==='string')await pool.query("UPDATE kite_push_jobs SET ticket=$2,sent_at=now(),next_attempt_at=now()+interval '15 minutes' WHERE id=$1",[row.id,ticket.id]);
        else if(ticket?.details?.error==='DeviceNotRegistered'){await disable(row);await finish(row);}
        else if(['MessageTooBig','InvalidCredentials','MismatchSenderId'].includes(ticket?.details?.error)){log('Push delivery rejected: '+ticket.details.error);await finish(row);}
        else await retry(row);
      }catch(error){if(signal?.aborted)return;await retry(row);log('Push delivery failed; retry scheduled.');}
    }
    // Bound node fan-out. Send separately because Expo batches must share a project.
    for(let i=0;i<rows.length;i+=4){
      if(signal?.aborted)return;
      const batch=rows.slice(i,i+4);
      const previews=await Promise.all(batch.map(row=>Promise.all([actorProfile(row.actor_fid),previewCast(row)])));
      for(const [index,row] of batch.entries()){
        if(signal?.aborted)return;
        await send(row,...previews[index]);
      }
    }
    const receipts=(await pool.query(`SELECT j.* FROM kite_push_jobs j JOIN kite_push_devices d ON d.installation_id=j.installation_id AND d.enabled AND d.generation=j.generation WHERE j.finished_at IS NULL AND j.ticket IS NOT NULL AND j.next_attempt_at<=now() ORDER BY j.id LIMIT 100`)).rows;
    if(!receipts.length)return;
    const result=await post('getReceipts',{ids:receipts.map(row=>row.ticket)});
    for(const row of receipts){
      const receipt=result[row.ticket];
      if(!receipt){await pool.query("UPDATE kite_push_jobs SET next_attempt_at=now()+interval '15 minutes' WHERE id=$1",[row.id]);continue;}
      if(receipt.details?.error==='MessageRateExceeded'){await retry(row);continue;}
      if(receipt.details?.error==='DeviceNotRegistered')await disable(row);
      else if(receipt.status==='error')log('Push receipt reported a delivery error.');
      await finish(row);
    }
  };
}
