const fs = require('fs');
const path = require('path');

// Firebase iOS: o plugin do React Native Firebase interrompe o prebuild se o
// GoogleService-Info.plist não existir. Enquanto o arquivo não for adicionado,
// o iOS segue sem Firebase (o serviço de Analytics vira no-op), sem quebrar a build.
const IOS_FIREBASE_PLIST = './GoogleService-Info.plist';
const hasIosFirebase = fs.existsSync(path.join(__dirname, IOS_FIREBASE_PLIST));
// Enquanto não houver plist, package.json → expo.autolinking.ios.exclude impede
// que os pods do Firebase entrem na build iOS. Ao adicionar o plist, remova essa
// exclusão para ativar o Firebase no iOS.
const iosExcluded = require('./package.json').expo?.autolinking?.ios?.exclude || [];
if (hasIosFirebase && iosExcluded.some((name) => name.startsWith('@react-native-firebase/'))) {
  console.warn('[firebase] GoogleService-Info.plist encontrado, mas o React Native Firebase ainda está em expo.autolinking.ios.exclude (package.json). Remova a exclusão para ativar o Firebase no iOS.');
}

module.exports = ({ config }) => {
  let plugins = [...(config.plugins || [])];

  if (hasIosFirebase) {
    // Firebase iOS exige frameworks estáticos.
    plugins = plugins.map((plugin) => {
      if (!Array.isArray(plugin) || plugin[0] !== 'expo-build-properties') return plugin;
      const [name, props = {}] = plugin;
      return [name, { ...props, ios: { ...(props.ios || {}), useFrameworks: 'static' } }];
    });
    // Firebase via CocoaPods: SPM + frameworks estáticos não é suportado
    // (o pod install falha com 'SPM + static linkage is not supported').
    plugins.push(['@react-native-firebase/app', { ios: { disableSPM: true } }]);
    // Sem IDFA: o app não pede permissão de rastreamento (ATT).
    plugins.push(['@react-native-firebase/analytics', { ios: { withoutAdIdSupport: true } }]);
  }

  // Xcode 26 requires every CocoaPods target to declare iOS 15 or newer.
  // Several third-party podspecs still declare older versions, so normalize
  // their generated build settings during Expo prebuild.
  plugins.push(require('./plugins/withIosPodsDeploymentTarget'));
  plugins.push('@bacons/apple-targets');

  const appGroupsKey = 'com.apple.security.application-groups';
  const entitlements = config.ios?.entitlements || {};
  const appleTeamId = process.env.EXPO_APPLE_TEAM_ID || config.ios?.appleTeamId;
  return {
    ...config,
    plugins,
    ios: {
      ...config.ios,
      ...(hasIosFirebase ? { googleServicesFile: IOS_FIREBASE_PLIST } : {}),
      ...(appleTeamId ? { appleTeamId } : {}),
      entitlements: {
        ...entitlements,
        [appGroupsKey]: [...new Set([
          ...(entitlements[appGroupsKey] || []),
          `group.${config.ios.bundleIdentifier}.saleswidget`,
        ])],
      },
    },
  };
};
