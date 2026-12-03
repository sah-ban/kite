import {router} from 'expo-router';
import {memo,type ReactNode} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {useQuery} from '../lib/hooks';
import {castKey,relativeTime,safeLink} from '../lib/model';
import type {NotificationItem} from '../lib/notifications';
import {useApp} from '../lib/state';
import {CastCard,CastPreviewThumbnail,CastText} from './CastCard';
import {HapticPressable as Pressable} from './HapticControls';
import {Avatar,Icon} from './ui';

const activity={
  mention:{label:'mentioned you',icon:'at-sign',light:'#6d48a2',dark:'#c6a9f3'},
  reply:{label:'replied to your cast',icon:'message-circle',light:'#255e97',dark:'#a0c9fb'},
  like:{label:'liked your cast',icon:'heart',light:'#a12e55',dark:'#ffaac2'},
  recast:{label:'recast your cast',icon:'repeat',light:'#326d49',dark:'#a5d6a4'},
  follow:{label:'followed you',icon:'user-plus',light:'#8b5520',dark:'#f2be85'},
} as const;

type Target=NonNullable<NotificationItem['target']>;

export const showsCastCard=(kind:NotificationItem['kind'])=>kind==='mention'||kind==='reply';

export const NotificationRow=memo(function NotificationRow({item,loadActivity}:{item:NotificationItem;loadActivity:boolean}){
  const target=item.kind==='follow'?undefined:item.cast?{fid:item.cast.data.fid,hash:item.cast.hash}:item.target;
  return target?<NotificationCastRow key={`${target.fid}:${target.hash}`} item={item} target={target} loadActivity={loadActivity}/>:<CompactNotificationRow item={item}/>;
});

function NotificationCastRow({item,target,loadActivity}:{item:NotificationItem;target:Target;loadActivity:boolean}){
  const {api,colors,dark,deletedCasts}=useApp();
  const {fid,hash}=target;
  const removed=deletedCasts.has(castKey({hash,data:{fid}}));
  const {value,loading}=useQuery(signal=>removed||item.cast?Promise.resolve(undefined):api.resolveCast(String(fid),hash,signal),[api,fid,hash,item.cast,removed]);
  const cast=removed?undefined:item.cast||value;
  if(cast&&showsCastCard(item.kind)){
    const {label,icon,light,dark:darkTint}=activity[item.kind];
    return <View style={{backgroundColor:colors.surface}}>
      <View style={styles.castHeading}>
        <Icon name={icon} size={14} color={dark?darkTint:light}/>
        <Text style={[styles.caption,{color:colors.muted}]}>{label.charAt(0).toUpperCase()+label.slice(1)}</Text>
      </View>
      <CastCard cast={cast} loadActivity={loadActivity}/>
    </View>;
  }
  const preview=<NotificationCastPreview cast={cast} kind={item.kind} loading={!removed&&loading}/>;
  return <CompactNotificationRow item={item} target={target} preview={preview}/>;
}

function NotificationCastPreview({cast,kind,loading}:{cast:NotificationItem['cast'];kind:NotificationItem['kind'];loading:boolean}){
  const {colors}=useApp();
  const body=cast?.data.castAddBody;
  const attachments=body?.embeds?.length?body.embeds:(body?.embedsDeprecated||[]).map(url=>({url}));
  const attachment=attachments.find(embed=>('castId' in embed&&embed.castId)||embed.url&&safeLink(embed.url));
  const hasText=!!(body?.text.trim()||body?.mentions?.length);
  const reaction=kind==='like'||kind==='recast';
  return <View style={[styles.preview,{backgroundColor:colors.background,borderColor:colors.line}]}>
    <View style={styles.previewCopy}>
      {reaction&&<Text style={[styles.caption,{color:colors.muted}]}>Your cast</Text>}
      {cast&&hasText?<CastText cast={cast} limit={200} numberOfLines={3} compact/>:
        (!attachment||!reaction)&&<Text style={[styles.previewStatus,{color:colors.muted}]}>
          {cast?(attachment?'Attachment':'Cast preview unavailable'):loading?'Loading preview…':'Cast unavailable'}
        </Text>}
    </View>
    {attachment&&<View style={styles.thumbnail}><CastPreviewThumbnail embed={attachment}/></View>}
  </View>;
}

function CompactNotificationRow({item,target,preview}:{item:NotificationItem;target?:Target;preview?:ReactNode}){
  const {api,colors,dark,profileRevision}=useApp();
  const {value:actor}=useQuery(()=>api.profile(item.actor),[api,item.actor,profileRevision]);
  const {label,icon,light,dark:darkTint}=activity[item.kind];
  const tint=dark?darkTint:light;
  const following=item.kind==='follow';
  const name=actor?.name||`FID ${item.actor}`;
  const time=relativeTime(item.timestamp);
  const openProfile=()=>router.push(`/profile/${item.actor}`);
  const avatar=<>
    <Avatar url={actor?.avatar} size={44}/>
    <View style={[styles.badge,{borderColor:colors.surface,backgroundColor:tint}]}>
      <Icon name={icon} size={12} color={dark?colors.background:'#fff'}/>
    </View>
  </>;
  return <View style={[styles.row,{borderColor:colors.line,backgroundColor:colors.surface}]}>
    {target?<Pressable accessibilityRole="link" accessibilityLabel={`View ${name}’s profile`} onPress={openProfile} style={styles.avatar}>{avatar}</Pressable>:<View style={styles.avatar}>{avatar}</View>}
    <Pressable accessibilityRole="link" accessibilityHint={target?'Opens the cast':'Opens the profile'} onPress={()=>target?router.push(`/cast/${target.fid}/${target.hash}`):openProfile()} style={({pressed})=>[styles.content,{opacity:pressed?.7:1}]}>
      <View style={styles.heading}>
        <Text style={{flex:1,color:colors.muted,fontSize:14,lineHeight:20}}>
          <Text style={{color:colors.ink,fontWeight:'700'}}>{name}</Text>{' '}{label}
        </Text>
        <Text style={[styles.caption,{color:colors.muted}]}>{time}</Text>
      </View>
      {preview}
      {following&&!!actor?.username&&<Text numberOfLines={1} style={[styles.caption,{color:colors.muted}]}>@{actor.username}</Text>}
    </Pressable>
  </View>;
}

const styles=StyleSheet.create({
  row:{flexDirection:'row',borderBottomWidth:1},
  avatar:{alignSelf:'flex-start',marginLeft:16,marginTop:14,width:44,height:44},
  badge:{position:'absolute',right:-4,bottom:-3,width:22,height:22,borderRadius:11,borderWidth:2,alignItems:'center',justifyContent:'center'},
  content:{flex:1,minWidth:0,minHeight:72,paddingVertical:14,paddingLeft:12,paddingRight:16,gap:5},
  heading:{flexDirection:'row',alignItems:'baseline',gap:8},
  castHeading:{flexDirection:'row',alignItems:'center',gap:6,paddingTop:10,paddingLeft:62,paddingRight:14},
  caption:{fontSize:12,lineHeight:17},
  preview:{flexDirection:'row',alignItems:'center',borderRadius:12,borderWidth:1,padding:9,marginTop:3,gap:9},
  previewCopy:{flex:1,minWidth:0,gap:2},
  previewStatus:{fontSize:13,lineHeight:18},
  thumbnail:{width:60,height:60},
});
