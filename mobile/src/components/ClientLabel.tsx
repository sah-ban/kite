import {feedback} from '../lib/haptics';
import {router} from 'expo-router';
import {Text} from 'react-native';
import {useApp} from '../lib/state';
import {useCastClient} from '../lib/use-cast-client';

export function ClientLabel({fid,signer}:{fid:number;signer:string}){
  const {colors}=useApp();
  const {value:client,loading}=useCastClient(fid,signer);
  const label=client?.logo==='farcaster'?'Farcaster':client?.username?`@${client.username}`:`Client FID ${client?.fid}`;
  return <Text style={{fontSize:12,lineHeight:18,color:colors.muted,textAlign:'right'}}>{client?<>Sent from <Text accessibilityRole="link" accessibilityLabel={`View ${label}`} onPress={event=>{event.stopPropagation();feedback('selection');router.push(`/profile/${client.fid}`);}} style={{textDecorationLine:'underline',color:colors.muted}}>{label}</Text></>:loading?'Resolving client…':'Unknown client'}</Text>;
}
