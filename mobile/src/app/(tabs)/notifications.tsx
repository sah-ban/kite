import {HapticPressable as Pressable} from '../../components/HapticControls';
import {router,Tabs,useFocusEffect,useIsFocused} from 'expo-router';
import {useCallback,useMemo,useRef,useState,type ReactNode} from 'react';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {AppState,FlatList,RefreshControl,ScrollView,Text,View,type ListRenderItemInfo} from 'react-native';
import {useApp} from '../../lib/state';
import {useNotifications} from '../../lib/notification-state';
import {groupNotifications,hasMoreNotifications,indexedNotifications,mergeNotifications,readNotifications,type IndexedNotificationPage,type NotificationGroup,type NotificationItem,type NotificationKind,type NotificationPage} from '../../lib/notifications';
import {Button,Loading,Notice} from '../../components/ui';
import {ScrollHeader} from '../../components/ScrollHeader';
import {useScrollHeader} from '../../lib/use-scroll-header';
import {SCROLL_HEADER_HEIGHT} from '../../lib/scroll-header';
import {NotificationPermissionPrompt} from '../../components/NotificationPermissionPrompt';
import {NotificationPushStatus} from '../../components/NotificationPushStatus';
import {NotificationRow,showsCastCard} from '../../components/NotificationRow';
import {NotificationActors} from '../../components/NotificationActors';

const filters=[['all','All'],['mention','Mentions'],['reply','Replies'],['quote','Quotes'],['like','Likes'],['recast','Recasts'],['follow','Follows']] as const;
const notificationKey=(group:NotificationGroup)=>group.id;
export default function Notifications(){
  const {account,colors}=useApp(),insets=useSafeAreaInsets();
  return <View style={{flex:1,paddingTop:insets.top,backgroundColor:colors.surface}}><NotificationPermissionPrompt/><Tabs.Screen options={{headerShown:false}}/><NotificationFeed key={account.session?.fid||0}/></View>;
}
function NotificationFeed(){
  const {api,account,colors}=useApp(),fid=account.session?.fid;
  const focused=useIsFocused();
  const motion=useScrollHeader();
  const {mode,error:setupError,retry:retrySetup,since,markSeen}=useNotifications();
  const [filter,setFilter]=useState<NotificationKind|'all'>('all'),[items,setItems]=useState<NotificationItem[]>([]),[live,setLive]=useState<IndexedNotificationPage>(),[legacy,setLegacy]=useState<NotificationPage>(),[busy,setBusy]=useState(false),[refreshing,setRefreshing]=useState(false),[error,setError]=useState(''),[updates,setUpdates]=useState(false),[revision,setRevision]=useState(0);
  const [quotesSupported,setQuotesSupported]=useState(false);
  const [actorGroupId,setActorGroupId]=useState<string>();
  const [visibleCasts,setVisibleCasts]=useState<Set<string>>(()=>new Set());
  const onViewableItemsChanged=useCallback(({viewableItems}:{viewableItems:{item:NotificationGroup;isViewable:boolean}[]})=>{
    const visible=new Set(viewableItems.filter(({item:group,isViewable})=>isViewable&&showsCastCard(group.item.kind)).map(({item})=>item.id));
    setVisibleCasts(previous=>previous.size===visible.size&&[...visible].every(id=>previous.has(id))?previous:visible);
  },[]);
  const renderNotification=useCallback(({item:group}:ListRenderItemInfo<NotificationGroup>)=>
    <NotificationRow group={group} loadActivity={focused&&visibleCasts.has(group.id)} onShowActors={setActorGroupId}/>,[focused,visibleCasts]);
  const activeRequest=useRef<AbortController|null>(null),currentPage=useRef<IndexedNotificationPage|undefined>(undefined),pending=useRef(false);
  const requestFilter=mode==='indexed'?filter:'all';
  const refresh=()=>{activeRequest.current?.abort();setRefreshing(true);setRevision(value=>value+1);};
  useFocusEffect(useCallback(()=>{
    if(!fid||mode==='loading'||mode==='error')return;
    const controller=new AbortController();activeRequest.current=controller;currentPage.current=undefined;pending.current=false;
    setItems([]);setLive(undefined);setLegacy(undefined);setError('');setUpdates(false);
    async function load(){
      if(pending.current||controller.signal.aborted||AppState.currentState!=='active')return;
      pending.current=true;if(!currentPage.current)setBusy(true);
      try{
        if(mode==='indexed'){
          const page=await indexedNotifications(api,fid!,{kind:requestFilter,since:since(),signal:controller.signal});
          if(controller.signal.aborted)return;
          setQuotesSupported(page.quotesSupported===true);
          // Polling only announces changes; keep row data and scroll geometry stable until refresh.
          const previous=currentPage.current;
          if(previous){
            setUpdates(JSON.stringify(page.items)!==JSON.stringify(previous.items.slice(0,50)));
            setLive(value=>value&&(value.workerOnline!==page.workerOnline||value.startedAt!==page.startedAt)?{...value,workerOnline:page.workerOnline,startedAt:page.startedAt}:value);
          }
          else{currentPage.current=page;setLive(page);setItems(page.items);if(AppState.currentState==='active')markSeen(page.serverTime);}
        }else{
          const page=await readNotifications(api,fid!,undefined,controller.signal);
          if(controller.signal.aborted)return;setLegacy(page);setItems(page.items);
        }
        setError('');
      }catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Could not load notifications.');}
      finally{if(!controller.signal.aborted)pending.current=false;if(!controller.signal.aborted){setBusy(false);setRefreshing(false);}}
    }
    void load();const timer=mode==='indexed'?setInterval(()=>void load(),10000):undefined;
    const listener=AppState.addEventListener('change',state=>{if(state==='active')void load();});
    return()=>{controller.abort();activeRequest.current?.abort();clearInterval(timer);listener.remove();};
    // Revision intentionally restarts the focused request after a manual refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[api,fid,mode,requestFilter,since,markSeen,revision]));
  async function more(){
    if(!fid||pending.current)return;
    const token=live?.nextPageToken;
    if(mode==='indexed'?!token:!legacy||!hasMoreNotifications(legacy.cursor))return;
    const controller=new AbortController();activeRequest.current=controller;pending.current=true;setBusy(true);setError('');
    try{
      if(mode==='indexed'){
        const page=await indexedNotifications(api,fid,{kind:filter,cursor:token,since:since(),signal:controller.signal});
        if(controller.signal.aborted)return;
        const merged={...page,items:[...items,...page.items.filter(item=>!items.some(old=>old.id===item.id))]};currentPage.current=merged;setLive(merged);setItems(merged.items);
      }else{
        const page=await readNotifications(api,fid,legacy!.cursor,controller.signal);if(controller.signal.aborted)return;
        const merged={...page,items:mergeNotifications(items,page.items)};setLegacy(merged);setItems(merged.items);
      }
    }catch(error){if(!controller.signal.aborted)setError(error instanceof Error?error.message:'Could not load older activity.');}
    finally{if(!controller.signal.aborted){pending.current=false;setBusy(false);}}
  }
  const grouped=useMemo(()=>groupNotifications(mode==='legacy'&&filter!=='all'?items.filter(item=>item.kind===filter):items),[mode,items,filter]);
  const actorGroup=actorGroupId?grouped.find(group=>group.id===actorGroupId):undefined;
  const availableFilters=filters.filter(([kind])=>kind!=='quote'||mode==='indexed'&&quotesSupported);
  const canScroll=!!fid&&(mode==='indexed'||mode==='legacy');
  const frame=(content:ReactNode)=><View style={{flex:1,overflow:'hidden'}}>
    {content}
    <ScrollHeader title="Notifications" hidden={canScroll&&motion.hidden} headerY={canScroll?motion.headerY:0} testID="notifications-header" rightAction={<NotificationPushStatus/>}/>
    {actorGroup&&<NotificationActors title={actorGroup.item.kind==='like'?'Likes':'Recasts'} actors={actorGroup.actors} onClose={()=>setActorGroupId(undefined)}/>}
  </View>;
  if(!fid)return frame(<View style={{flex:1,paddingTop:SCROLL_HEADER_HEIGHT,justifyContent:'center'}}><Notice title="Your activity, in one place." icon="bell">Sign in to see mentions, replies, likes, recasts and follows.</Notice><View style={{paddingHorizontal:28}}><Button label="Sign in" onPress={()=>router.push('/sign-in')}/></View></View>);
  if(mode==='loading')return frame(<View style={{paddingTop:SCROLL_HEADER_HEIGHT}}><Loading/></View>);
  if(mode==='error')return frame(<View style={{paddingTop:SCROLL_HEADER_HEIGHT}}><Notice title="Couldn’t prepare notifications" icon="bell" retry={retrySetup}>{setupError}</Notice></View>);
  return frame(<FlatList data={grouped} onScroll={motion.onScroll} onViewableItemsChanged={onViewableItemsChanged} scrollEventThrottle={32} contentContainerStyle={{paddingTop:SCROLL_HEADER_HEIGHT}} keyExtractor={notificationKey} renderItem={renderNotification} initialNumToRender={8} maxToRenderPerBatch={4} windowSize={5} refreshControl={<RefreshControl progressViewOffset={SCROLL_HEADER_HEIGHT} refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]}/>} ListHeaderComponent={<View>
      <View style={{backgroundColor:colors.surface,borderBottomWidth:1,borderColor:colors.line}}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{paddingHorizontal:14,paddingVertical:10,gap:8}}>{availableFilters.map(([kind,label])=><Pressable key={kind} accessibilityRole="button" accessibilityState={{selected:filter===kind}} onPress={()=>setFilter(kind)} style={{paddingHorizontal:14,paddingVertical:10,borderRadius:20,backgroundColor:filter===kind?colors.accent:colors.soft}}><Text style={{fontSize:13,fontWeight:'600',color:filter===kind?colors.background:colors.muted}}>{label}</Text></Pressable>)}</ScrollView></View>
      {!!error&&<View accessibilityRole="alert" style={{padding:16,gap:10}}><Text style={{color:colors.danger}}>{error}</Text><Button label="Retry" quiet disabled={busy} onPress={()=>items.length&&(live?.nextPageToken||legacy&&hasMoreNotifications(legacy.cursor))?void more():refresh()}/></View>}
      {!!legacy?.errors.length&&<View style={{padding:16,gap:10}}><Text style={{color:colors.danger}}>Some activity could not load: {legacy.errors.join(', ')}.</Text><Button label="Retry" quiet disabled={busy} onPress={()=>void more()}/></View>}
      {live&&(!live.workerOnline||!live.startedAt)&&<Text accessibilityRole="text" style={{padding:16,color:colors.muted}}>{!live.startedAt?'Waiting for notification indexing to start…':'Updates are reconnecting. Saved activity is shown below.'}</Text>}
      {updates&&<Button label="Activity has changed · Refresh" quiet onPress={refresh}/>}
    </View>} ListEmptyComponent={busy?<Loading/>:<Notice title={error?'Notifications are unavailable':filter==='all'?'You’re all caught up':`No ${filters.find(([kind])=>kind===filter)?.[1].toLowerCase()} yet`} icon="bell">{error?'Retry to check again.':mode==='indexed'?'New activity will appear here automatically.':'Refresh or load older activity to check for more.'}</Notice>}
    ListFooterComponent={<View style={{padding:18,gap:16,paddingBottom:32}}>{busy&&items.length>0?<Loading/>:(live?.nextPageToken||legacy&&hasMoreNotifications(legacy.cursor))?<Button label="Load more activity" quiet onPress={()=>void more()}/>:null}{live&&<Text style={{color:colors.muted,fontSize:12,lineHeight:18,textAlign:'center'}}>New activity{live.startedAt?` since ${new Date(live.startedAt).toLocaleString()}`:' after setup'} · Kept for {live.historyDays} days. Earlier activity is not imported.</Text>}{legacy&&<Text style={{color:colors.muted,fontSize:12,lineHeight:18,textAlign:'center'}}>Replies, likes and recasts checked on {legacy.cursor.scanned} of your recent casts. Mentions and follows load separately.</Text>}</View>}/>);
}
