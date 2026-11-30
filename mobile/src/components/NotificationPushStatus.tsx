import {ActivityIndicator,Text,View} from 'react-native';
import {HapticPressable as Pressable} from './HapticControls';
import {Icon} from './ui';
import {useApp} from '../lib/state';
import {usePush} from '../lib/push-state';

export function NotificationPushStatus(){
  const {account,accountBusy,colors}=useApp(),push=usePush();
  if(!account.session||!push.supported||push.enabled)return null;
  if(push.busy)return <View style={{width:56,height:44,alignItems:'center',justifyContent:'center'}}><ActivityIndicator accessibilityLabel="Updating push notifications" color={colors.muted} size="small"/></View>;
  return <Pressable accessibilityRole="button" accessibilityLabel="Push notifications are off" accessibilityHint="Tap to enable notifications or open phone settings." disabled={accountBusy} accessibilityState={{disabled:accountBusy}} onPress={push.enable} style={({pressed})=>({width:60,height:44,alignItems:'center',justifyContent:'center',opacity:accountBusy?.45:pressed?.65:1})}>
    <View style={{flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:8,paddingVertical:6,borderRadius:14,maxWidth:'100%',backgroundColor:colors.soft}}><Icon name="bell-off" size={15} color={colors.muted}/><Text numberOfLines={1} style={{fontSize:12,fontWeight:'600',color:colors.muted,flexShrink:1}}>Off</Text></View>
  </Pressable>;
}
