import {Image} from 'expo-image';
import {useEffect,useState} from 'react';
import {GestureDetector,usePanGesture,usePinchGesture,useSimultaneousGestures,useTapGesture,type NativeGesture} from 'react-native-gesture-handler';
import Animated,{useAnimatedStyle,useDerivedValue,useSharedValue,withTiming} from 'react-native-reanimated';
import {scheduleOnRN} from 'react-native-worklets';
import {boundImageTransform,initialImageTransform,pinchImageTransform,type ImageSize} from '../lib/image-zoom';

export function ZoomableImage({url,position,viewport,active,pager,onZoomChange,onLoad,onError}:{url:string;position:number;viewport:ImageSize;active:boolean;pager:NativeGesture;onZoomChange:(zoomed:boolean)=>void;onLoad:()=>void;onError:()=>void}){
  const [image,setImage]=useState(viewport);
  const pose=useSharedValue(initialImageTransform),start=useSharedValue(initialImageTransform),anchor=useSharedValue({x:0,y:0});
  useEffect(()=>{pose.set(initialImageTransform);},[active,url,viewport.width,viewport.height,pose]);
  const canPan=useDerivedValue(()=>active&&pose.get().scale>1);
  const pinch=usePinchGesture({
    enabled:active,block:pager,
    onActivate:event=>{start.set(pose.get());anchor.set({x:event.focalX,y:event.focalY});scheduleOnRN(onZoomChange,true);},
    onUpdate:event=>{pose.set(pinchImageTransform(start.get(),anchor.get(),{x:event.focalX,y:event.focalY},event.scale,viewport,image));},
    onFinalize:()=>{scheduleOnRN(onZoomChange,pose.get().scale>1);},
  });
  const pan=usePanGesture({
    enabled:canPan,maxPointers:1,block:pager,
    onActivate:()=>{start.set(pose.get());},
    onUpdate:event=>{pose.set(boundImageTransform({...pose.get(),x:start.get().x+event.translationX,y:start.get().y+event.translationY},viewport,image));},
  });
  const doubleTap=useTapGesture({
    enabled:active,numberOfTaps:2,maxDelay:250,
    onDeactivate:event=>{
      if(event.canceled)return;
      const point={x:event.x,y:event.y};
      const next=pose.get().scale>1?initialImageTransform:pinchImageTransform(pose.get(),point,point,2.5,viewport,image);
      pose.set(withTiming(next,{duration:180}));scheduleOnRN(onZoomChange,next.scale>1);
    },
  });
  const gesture=useSimultaneousGestures(pinch,pan,doubleTap);
  const style=useAnimatedStyle(()=>({transform:[{translateX:pose.get().x},{translateY:pose.get().y},{scale:pose.get().scale}]}));
  return <GestureDetector gesture={gesture}><Animated.View collapsable={false} style={{width:viewport.width,height:viewport.height,overflow:'hidden'}} accessibilityHint="Pinch or double-tap to zoom. Drag to move the zoomed image.">
    <Animated.View style={[{width:'100%',height:'100%'},style]}><Image source={{uri:url}} accessibilityLabel={`Cast image ${position}`} contentFit="contain" style={{width:'100%',height:'100%'}} onLoad={event=>{if(event.source.width>0&&event.source.height>0)setImage({width:event.source.width,height:event.source.height});onLoad();}} onError={onError}/></Animated.View>
  </Animated.View></GestureDetector>;
}
