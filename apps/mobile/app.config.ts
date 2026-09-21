import type { ConfigContext, ExpoConfig } from 'expo/config';

const required = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is required`);
  return value;
};

const optional = (name: string) => {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
};

const firebaseClientFile = (easFileEnvName: string, localPath: string) => {
  const easFilePath = optional(easFileEnvName);
  if (easFilePath) return easFilePath;
  if (process.env.CI === 'true' || process.env.EAS_BUILD === 'true') return undefined;
  return localPath;
};

export default ({ config }: ConfigContext): ExpoConfig => {
  const iosGoogleServicesFile = firebaseClientFile('GOOGLE_SERVICE_INFO_PLIST', './GoogleService-Info.plist');
  const androidGoogleServicesFile = firebaseClientFile('GOOGLE_SERVICES_JSON', './google-services.json');

  return {
    ...config,
    name: required('EXPO_PUBLIC_APP_NAME'),
    owner: 'anirudh-geu',
    slug: required('EXPO_PUBLIC_APP_SLUG'),
    scheme: required('EXPO_PUBLIC_APP_SCHEME'),
    version: '0.1.0',
    orientation: 'portrait',
    userInterfaceStyle: 'light',
    plugins: [
      '@react-native-firebase/app',
      '@react-native-firebase/auth',
      'expo-router',
      ['expo-image-picker', { photosPermission: 'Allow access to select listing photos.' }],
      ['expo-build-properties', { ios: { deploymentTarget: '15.1' }, android: { minSdkVersion: 29 } }]
    ],
    experiments: { typedRoutes: true },
    ios: {
      supportsTablet: true,
      bundleIdentifier: required('IOS_BUNDLE_IDENTIFIER'),
      ...(iosGoogleServicesFile ? { googleServicesFile: iosGoogleServicesFile } : {})
    },
    android: {
      package: required('ANDROID_PACKAGE_IDENTIFIER'),
      ...(androidGoogleServicesFile ? { googleServicesFile: androidGoogleServicesFile } : {})
    },
    extra: {
      ...config.extra,
      eas: {
        ...config.extra?.eas,
        projectId: 'a961af53-ce7a-4451-b136-d0cdab1ea10f'
      }
    },
    web: { bundler: 'metro' }
  };
};
