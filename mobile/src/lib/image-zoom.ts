export type ImageSize={width:number;height:number};
export type ImageTransform={scale:number;x:number;y:number};
export const initialImageTransform:ImageTransform={scale:1,x:0,y:0};

export function boundImageTransform(value:ImageTransform,viewport:ImageSize,image:ImageSize):ImageTransform{
  'worklet';
  const scale=Math.max(1,Math.min(4,Number.isFinite(value.scale)?value.scale:1));
  const fit=Math.min(viewport.width/Math.max(1,image.width),viewport.height/Math.max(1,image.height));
  const maxX=Math.max(0,(image.width*fit*scale-viewport.width)/2);
  const maxY=Math.max(0,(image.height*fit*scale-viewport.height)/2);
  return {scale,x:maxX?Math.max(-maxX,Math.min(maxX,Number.isFinite(value.x)?value.x:0)):0,y:maxY?Math.max(-maxY,Math.min(maxY,Number.isFinite(value.y)?value.y:0)):0};
}

export function pinchImageTransform(start:ImageTransform,anchor:{x:number;y:number},focal:{x:number;y:number},relativeScale:number,viewport:ImageSize,image:ImageSize):ImageTransform{
  'worklet';
  const scale=Math.max(1,Math.min(4,start.scale*relativeScale)),ratio=scale/start.scale;
  return boundImageTransform({scale,x:focal.x-viewport.width/2-(anchor.x-viewport.width/2-start.x)*ratio,y:focal.y-viewport.height/2-(anchor.y-viewport.height/2-start.y)*ratio},viewport,image);
}
