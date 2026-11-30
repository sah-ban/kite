import test from 'node:test';
import assert from 'node:assert/strict';
import {boundImageTransform,initialImageTransform,pinchImageTransform} from '../src/lib/image-zoom';

test('zoom respects fitted landscape and portrait image bounds and limits scale to 1–4',()=>{
  const viewport={width:400,height:800};
  assert.deepEqual(boundImageTransform({scale:2,x:999,y:-999},viewport,{width:1600,height:800}),{scale:2,x:200,y:0});
  assert.deepEqual(boundImageTransform({scale:2,x:999,y:-999},viewport,{width:400,height:1600}),{scale:2,x:0,y:-400});
  assert.deepEqual(boundImageTransform({scale:9,x:999,y:999},viewport,{width:1600,height:800}),{scale:4,x:600,y:0});
  assert.deepEqual(boundImageTransform({scale:.5,x:999,y:-999},viewport,{width:1600,height:800}),initialImageTransform);
});
test('pinch zoom stays under the focal point and supports moving the fingers together',()=>{
  const size={width:400,height:400},point={x:300,y:200};
  const zoomed=pinchImageTransform(initialImageTransform,point,point,2,size,size);
  assert.deepEqual(zoomed,{scale:2,x:-100,y:0});
  assert.equal(200+zoomed.x+(point.x-200)*zoomed.scale,point.x);
  assert.deepEqual(pinchImageTransform(zoomed,point,{x:350,y:250},1,size,size),{scale:2,x:-50,y:50});
  assert.deepEqual(pinchImageTransform(zoomed,point,point,.5,size,size),initialImageTransform);
});
test('repeated zooms retain pan offsets while zooming out clears them',()=>{
  const size={width:400,height:400},center={x:200,y:200};
  assert.deepEqual(pinchImageTransform({scale:2,x:50,y:-50},center,center,1.5,size,size),{scale:3,x:75,y:-75});
  assert.deepEqual(boundImageTransform({scale:1,x:75,y:-75},size,size),initialImageTransform);
  assert.deepEqual(boundImageTransform({scale:NaN,x:Infinity,y:NaN},size,size),initialImageTransform);
});
