import {router} from 'expo-router';
import {memo,type ReactNode} from 'react';
import {StyleSheet,Text,View} from 'react-native';
import {useQuery} from '../lib/hooks';
import {castKey,relativeTime,safeLink} from '../lib/model';
import {notificationTarget,type NotificationGroup,type NotificationItem} from '../lib/notifications';
import {useApp} from '../lib/state';
import {QuoteIcon} from './CastActionIcons';
import {CastCard,CastPreviewThumbnail,CastText} from './CastCard';
import {HapticPressable as Pressable} from './HapticControls';
import {Avatar,Icon} from './ui';

const activity={
  mention:{label:'mentioned you',icon:'at-sign',light:'#6d48a2',dark:'#c6a9f3'},
  reply:{label:'replied to your cast',icon:'message-circle',light:'#255e97',dark:'#a0c9fb'},
  quote:{label:'quoted your cast',light:'#6d48a2',dark:'#c6a9f3'},
  like:{label:'liked',icon:'heart',light:'#a12e55',dark:'#ffaac2'},
  recast:{label:'recast',icon:'repeat',light:'#326d49',dark:'#a5d6a4'},
  follow:{label:'followed you',icon:'user-plus',light:'#8b5520',dark:'#f2be85'},
} as const;

type Target=NonNullable<NotificationItem['target']>;
type NotificationRowProps={group:NotificationGroup;loadActivity:boolean;onShowActors:(id:string)=>void};

export const showsCastCard=(kind:NotificationItem['kind'])=>kind==='mention'||kind==='reply'||kind==='quote';

function NotificationIcon({kind,size,color}:{kind:NotificationItem['kind'];size:number;color:string}){
  return kind==='quote'?<QuoteIcon size={size} color={color}/>:<Icon name={activity[kind].icon} size={size} color={color}/>;
}

export const NotificationRow=memo(function NotificationRow({group,loadActivity,onShowActors}:NotificationRowProps){
  const target=notificationTarget(group.item);
  return target?<NotificationCastRow key={`${target.fid}:${target.hash}`} group={group} target={target} loadActivity={loadActivity} onShowActors={onShowActors}/>:<CompactNotificationRow group={group} onShowActors={onShowActors}/>;
});

function NotificationCastRow({group,target,loadActivity,onShowActors}:NotificationRowProps&{target:Target}){
  const {api,colors,dark,deletedCasts}=useApp();
  const {item}=group;
  const {fid,hash}=target;
  const removed=deletedCasts.has(castKey({hash,data:{fid}}));
  const {value,loading}=useQuery(signal=>removed||item.cast?Promise.resolve(undefined):api.resolveCast(String(fid),hash,signal),[api,fid,hash,item.cast,removed]);
  const cast=removed?undefined:item.cast||value;
  if(cast&&showsCastCard(item.kind)){
    const {label,light,dark:darkTint}=activity[item.kind];
    return <View style={{backgroundColor:colors.surface}}>
      <View style={styles.castHeading}>
        <NotificationIcon kind={item.kind} size={14} color={dark?darkTint:light}/>
        <Text style={[styles.caption,{color:colors.muted}]}>{label.charAt(0).toUpperCase()+label.slice(1)}</Text>
      </View>
      <CastCard cast={cast} loadActivity={loadActivity}/>
    </View>;
  }
  const preview=<NotificationCastPreview cast={cast} loading={!removed&&loading}/>;
  return <CompactNotificationRow group={group} target={target} preview={preview} onShowActors={onShowActors}/>;
}

function NotificationCastPreview({cast,loading}:{cast:NotificationItem['cast'];loading:boolean}){
  const {colors}=useApp();
  const body=cast?.data.castAddBody;
  const attachments=body?.embeds?.length?body.embeds:(body?.embedsDeprecated||[]).map(url=>({url}));
  const attachment=attachments.find(embed=>('castId' in embed&&embed.castId)||embed.url&&safeLink(embed.url));
  const hasText=!!(body?.text.trim()||body?.mentions?.length);
  return <View style={[styles.preview,{backgroundColor:colors.background,borderColor:colors.line}]}>
    {cast&&hasText?<View style={styles.previewCopy}><CastText cast={cast} limit={200} numberOfLines={3} compact/></View>:
      !attachment&&<Text style={[styles.previewStatus,{color:colors.muted}]}>
        {cast?'Cast preview unavailable':loading?'Loading preview…':'Cast unavailable'}
      </Text>}
    {attachment&&<View style={styles.thumbnail}><CastPreviewThumbnail embed={attachment}/></View>}
  </View>;
}

function CompactNotificationRow({group,target,preview,onShowActors}:{group:NotificationGroup;target?:Target;preview?:ReactNode;onShowActors:NotificationRowProps['onShowActors']}){
  const {api,colors,dark,profileRevision}=useApp();
  const {item,actors}=group;
  const {value:actor}=useQuery(()=>api.profile(item.actor),[api,item.actor,profileRevision]);
  const {label,light,dark:darkTint}=activity[item.kind];
  const tint=dark?darkTint:light;
  const following=item.kind==='follow';
  const name=actor?.name||`FID ${item.actor}`;
  const time=relativeTime(item.timestamp);
  const others=actors.length-1;
  const grouped=!!target&&others>0;
  const actorSummary=grouped?`and ${others} ${others===1?'other':'others'}`:'';
  const openProfile=()=>router.push(`/profile/${item.actor}`);
  const openTarget=()=>target?router.push(`/cast/${target.fid}/${target.hash}`):openProfile();
  const avatar=<>
    <Avatar url={actor?.avatar} size={44}/>
    <View style={[styles.badge,{borderColor:colors.surface,backgroundColor:tint}]}>
      <NotificationIcon kind={item.kind} size={12} color={dark?colors.background:'#fff'}/>
    </View>
  </>;
  const title=<Text style={{color:colors.muted,fontSize:14,lineHeight:20}}>
    <Text style={{color:colors.ink,fontWeight:'700'}}>{name}</Text>{' '}
    {grouped&&<><Text style={{color:colors.accent,fontWeight:'600',textDecorationLine:'underline'}}>{actorSummary}</Text>{' '}</>}{label}
  </Text>;
  const timestamp=<Text style={[styles.caption,{color:colors.muted}]}>{time}</Text>;
  return <View style={[styles.row,{borderColor:colors.line,backgroundColor:colors.surface}]}>
    {target&&!grouped?<Pressable accessibilityRole="link" accessibilityLabel={`View ${name}’s profile`} onPress={openProfile} style={styles.avatar}>{avatar}</Pressable>:<View style={styles.avatar}>{avatar}</View>}
    {grouped?<View style={[styles.content,styles.groupContent]}>
      <View style={[styles.heading,styles.groupHeading]}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${name} ${actorSummary} ${label}`} accessibilityHint="Shows everyone in this notification" onPress={()=>onShowActors(group.id)} style={styles.actorSummary}>{title}</Pressable>
        {timestamp}
      </View>
      <Pressable accessibilityRole="link" accessibilityLabel="Open cast" onPress={openTarget} style={({pressed})=>({opacity:pressed?.7:1})}>{preview}</Pressable>
    </View>:<Pressable accessibilityRole="link" accessibilityHint={target?'Opens the cast':'Opens the profile'} onPress={openTarget} style={({pressed})=>[styles.content,{opacity:pressed?.7:1}]}>
      <View style={styles.heading}><View style={styles.title}>{title}</View>{timestamp}</View>
      {preview}
      {following&&!!actor?.username&&<Text numberOfLines={1} style={[styles.caption,{color:colors.muted}]}>@{actor.username}</Text>}
    </Pressable>}
  </View>;
}

const styles=StyleSheet.create({
  row:{flexDirection:'row',borderBottomWidth:1},
  avatar:{alignSelf:'flex-start',marginLeft:16,marginTop:14,width:44,height:44},
  badge:{position:'absolute',right:-4,bottom:-3,width:22,height:22,borderRadius:11,borderWidth:2,alignItems:'center',justifyContent:'center'},
  content:{flex:1,minWidth:0,minHeight:72,paddingVertical:14,paddingLeft:12,paddingRight:16,gap:5},
  heading:{flexDirection:'row',alignItems:'baseline',gap:8},
  title:{flex:1,minWidth:0},
  groupContent:{paddingTop:4,gap:0},
  groupHeading:{alignItems:'center'},
  actorSummary:{flex:1,minWidth:0,minHeight:44,justifyContent:'center'},
  castHeading:{flexDirection:'row',alignItems:'center',gap:6,paddingTop:10,paddingLeft:62,paddingRight:14},
  caption:{fontSize:12,lineHeight:17},
  preview:{flexDirection:'row',alignItems:'center',borderRadius:12,borderWidth:1,padding:9,marginTop:3,gap:9},
  previewCopy:{flex:1,minWidth:0},
  previewStatus:{fontSize:13,lineHeight:18},
  thumbnail:{width:60,height:60},
});
