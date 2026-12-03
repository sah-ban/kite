import {router} from 'expo-router';
import {FlatList,Modal,StyleSheet,Text,View} from 'react-native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useApp} from '../lib/state';
import {Person} from './CastCard';
import {HapticPressable as Pressable} from './HapticControls';
import {Icon} from './ui';

export function NotificationActors({title,actors,onClose}:{title:string;actors:readonly number[];onClose:()=>void}){
  const {colors}=useApp();
  const insets=useSafeAreaInsets();
  return <Modal transparent visible animationType="fade" statusBarTranslucent onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <Pressable accessible={false} importantForAccessibility="no" onPress={onClose} style={StyleSheet.absoluteFill}/>
      <View accessibilityViewIsModal onAccessibilityEscape={onClose} style={[styles.sheet,{backgroundColor:colors.surface,paddingBottom:Math.max(insets.bottom,12)}]}>
        <View style={[styles.heading,{borderColor:colors.line}]}>
          <Text accessibilityRole="header" style={{flex:1,color:colors.ink,fontSize:19,fontWeight:'700'}}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} style={styles.close}><Icon name="x" color={colors.muted}/></Pressable>
        </View>
        <FlatList data={actors} initialNumToRender={8} keyExtractor={fid=>String(fid)} style={styles.people} renderItem={({item:fid})=>
          <Pressable accessibilityRole="link" accessibilityHint="Opens the profile" onPress={()=>{onClose();router.push(`/profile/${fid}`);}} style={styles.person}>
            <Person fid={fid} dense profileLink={false}/>
          </Pressable>}/>
      </View>
    </View>
  </Modal>;
}

const styles=StyleSheet.create({
  backdrop:{flex:1,justifyContent:'flex-end',backgroundColor:'#00000066'},
  sheet:{maxHeight:'75%',width:'100%',maxWidth:560,alignSelf:'center',borderTopLeftRadius:24,borderTopRightRadius:24,overflow:'hidden'},
  heading:{flexDirection:'row',alignItems:'center',paddingLeft:18,paddingRight:8,minHeight:56,borderBottomWidth:1},
  close:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  people:{flexGrow:0},
  person:{minHeight:56,paddingHorizontal:18,paddingVertical:8,justifyContent:'center'},
});
