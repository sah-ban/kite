import {Image} from 'expo-image';
import type {CastClient,ClientLogo} from '../lib/cast-clients';
import {useQuery} from '../lib/hooks';
import {useApp} from '../lib/state';
import {Avatar} from './ui';

const logos:Record<Exclude<ClientLogo,'farcaster'>,number>={
  terminus:require('../../assets/clients/terminus.jpg'),
  neynar:require('../../assets/clients/neynar.png'),
  firefly:require('../../assets/clients/firefly.png'),
  kite:require('../../assets/kite-mark.png'),
};

function FarcasterAvatar({fid,size}:{fid:number;size:number}){
  const {api,profileRevision}=useApp();
  const {value}=useQuery(()=>api.profile(fid),[api,fid,profileRevision]);
  return <Avatar url={value?.avatar} size={size}/>;
}

export function ClientAvatar({client,size=22}:{client:CastClient;size?:number}){
  const {colors}=useApp();
  if(client.logo==='farcaster')return <FarcasterAvatar fid={client.fid} size={size}/>;
  return client.logo?<Image source={logos[client.logo]} contentFit="contain" style={{width:size,height:size,borderRadius:size/2,backgroundColor:colors.soft}} accessibilityIgnoresInvertColors/>:<Avatar url={client.avatar} size={size}/>;
}
