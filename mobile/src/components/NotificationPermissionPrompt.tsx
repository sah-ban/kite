import {useIsFocused} from 'expo-router';
import {useEffect,useRef} from 'react';
import {useApp} from '../lib/state';
import {usePush} from '../lib/push-state';

export function NotificationPermissionPrompt(){
  const {account}=useApp(),fid=account.session?.fid;
  const {supported,busy,enabled,requestOnOpen}=usePush(),focused=useIsFocused();
  const attempted=useRef<number|undefined>(undefined);
  useEffect(()=>{
    if(!focused||!fid){attempted.current=undefined;return;}
    // Wait for restore/token reconciliation before attempting this focused visit.
    if(!supported||busy||enabled||attempted.current===fid)return;
    attempted.current=fid;requestOnOpen();
  },[focused,fid,supported,busy,enabled,requestOnOpen]);
  return null;
}
