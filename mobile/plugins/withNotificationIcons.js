const {mkdir,readFile,writeFile}=require('node:fs/promises');
const {join}=require('node:path');
const {withAndroidManifest,withDangerousMod}=require('expo/config-plugins');

const expoReceiver='expo.modules.notifications.service.NotificationsService';
const kiteReceiver='dev.sahban.kite.notifications.KiteNotificationsService';
const icons={
  mention:'M20,12 L20,9 A7,7 0,1 0,17 18 M20,9 L20,13 Q20,16 17,16 Q15,16 15,13 L15,9 M15,11 A3,3 0,1 0,9 11 A3,3 0,1 0,15 11',
  reply:'M12,4 A8,8 0,0 0,5 16 L4,20 L8,19 A8,8 0,1 0,12 4 Z',
  like:'M12,20 L5,13 Q1,9 5,6 Q8,3 12,7 Q16,3 19,6 Q23,9 19,13 Z',
  recast:'M4,10 L4,8 Q4,6 6,6 L20,6 M16,2 L20,6 L16,10 M20,14 L20,16 Q20,18 18,18 L4,18 M8,14 L4,18 L8,22',
  follow:'M11,8 A3.5,3.5 0,1 1,4 8 A3.5,3.5 0,1 1,11 8 M2,20 L2,18 Q2,14 7.5,14 Q13,14 13,18 L13,20 M18,8 L18,16 M14,12 L22,12',
};

module.exports=config=>{
  const packageName=config.android.package;
  config=withAndroidManifest(config,config=>{
    const manifest=config.modResults.manifest;
    manifest.$['xmlns:tools']='http://schemas.android.com/tools';
    const application=manifest.application[0];
    const receivers=(application.receiver||[]).filter(receiver=>![expoReceiver,kiteReceiver].includes(receiver.$['android:name']));
    // Keep Expo's receiver behavior while using Kite's foreground notification builder.
    application.receiver=[...receivers,
      {$:{'android:name':expoReceiver,'tools:node':'remove'}},
      {$:{'android:name':kiteReceiver,'android:enabled':'true','android:exported':'false'},'intent-filter':[{
        $:{'android:priority':'-1'},
        action:['expo.modules.notifications.NOTIFICATION_EVENT','android.intent.action.BOOT_COMPLETED','android.intent.action.REBOOT','android.intent.action.QUICKBOOT_POWERON','com.htc.intent.action.QUICKBOOT_POWERON','android.intent.action.MY_PACKAGE_REPLACED'].map(name=>({$:{'android:name':name}})),
      }]},
    ];
    return config;
  });
  return withDangerousMod(config,['android',async config=>{
    const main=join(config.modRequest.platformProjectRoot,'app','src','main');
    const drawables=join(main,'res','drawable');
    const sources=join(main,'java','dev','sahban','kite','notifications');
    await Promise.all([mkdir(drawables,{recursive:true}),mkdir(sources,{recursive:true})]);
    await Promise.all(Object.entries(icons).map(([kind,path])=>writeFile(join(drawables,`kite_notification_${kind}.xml`),`<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
    <path android:strokeColor="#FFFFFFFF" android:strokeWidth="2.3" android:strokeLineCap="round"
        android:strokeLineJoin="round" android:fillColor="${kind==='like'?'#FFFFFFFF':'#00000000'}" android:pathData="${path}" />
</vector>\n`)));
    const source=await readFile(join(__dirname,'KiteNotificationsService.kt'),'utf8');
    await writeFile(join(sources,'KiteNotificationsService.kt'),source.replace('import KITE_APP_RESOURCES',`import ${packageName}.R`));
    return config;
  }]);
};
