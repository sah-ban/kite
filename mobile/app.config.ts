import {existsSync} from 'node:fs';
import type { ExpoConfig } from 'expo/config';

const development = process.env.APP_VARIANT === 'development';
const config: ExpoConfig = {
  name: development ? 'Kite Dev' : 'Kite',
  slug: 'kite',
  owner: 'sahban',
  version: '0.1.2',
  runtimeVersion: {policy:'fingerprint'},
  updates: {
    url: 'https://u.expo.dev/4fa69886-b775-4371-8e05-d67d23e9169b',
    checkAutomatically: 'ON_LOAD',
    fallbackToCacheTimeout: 0,
  },
  scheme: development ? 'kite-dev' : 'kite',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: './assets/icon.png',
  platforms: ['android', 'web'],
  android: {
    package: development ? 'dev.sahban.kite.dev' : 'dev.sahban.kite',
    versionCode: 1,
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON || (existsSync('./google-services.json')?'./google-services.json':undefined),
    adaptiveIcon: {foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#ffffff'},
    blockedPermissions: ['android.permission.RECORD_AUDIO', 'android.permission.READ_MEDIA_AUDIO', 'android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE', 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED', 'android.permission.SYSTEM_ALERT_WINDOW'],
  },
  plugins: [['expo-notifications',{defaultChannel:'activity',color:'#326d49'}], './plugins/withNotificationIcons', 'expo-router', 'expo-status-bar', 'expo-image', 'expo-font', ['expo-secure-store',{configureAndroidBackup:true}], ['expo-image-picker',{cameraPermission:false,microphonePermission:false}], ['expo-video',{supportsBackgroundPlayback:false,supportsPictureInPicture:false}], './plugins/withOptionalPortrait'],
  experiments: {typedRoutes: true},
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL || 'https://kite.sahban.dev',
    eas: {projectId: '4fa69886-b775-4371-8e05-d67d23e9169b'},
  },
};
export default config;
