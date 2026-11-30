export type PushPermissionMode='restore'|'manual'|'automatic'|'resume';
type Permission={granted:boolean;canAskAgain:boolean;status:string};
type PromptStorage={getItem:(key:string)=>Promise<string|null>;setItem:(key:string,value:string)=>Promise<void>};
const PROMPTED='kite.mobile.push.permission-prompted.v1';

export async function requestPushPermission<T extends Permission>(mode:PushPermissionMode,status:T,storage:PromptStorage,request:()=>Promise<T>):Promise<T>{
  if(mode==='restore'||mode==='resume'||status.granted||!status.canAskAgain)return status;
  if(mode==='automatic'){
    if(status.status!=='undetermined'||await storage.getItem(PROMPTED))return status;
    // Remember before opening the OS dialog, including when it is dismissed.
    await storage.setItem(PROMPTED,'true');
  }
  return request();
}
