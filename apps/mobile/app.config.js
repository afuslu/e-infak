const fs = require('fs');
const path = require('path');

// Kuruma özel uygulamalar. Yenisi scripts/add-tenant.mjs ile eklenir.
const TENANTS = require('./src/config/tenants.json');

module.exports = ({ config }) => {
  const tenantKey = (process.env.EXPO_PUBLIC_TENANT || '').trim().toLowerCase();
  const profile = TENANTS[tenantKey];
  if (tenantKey && !profile) throw new Error(`src/config/tenants.json içinde "${tenantKey}" yok`);

  if (!profile) {
    return config;
  }

  const assets = `./assets/tenants/${tenantKey}`;
  const expo = JSON.parse(JSON.stringify(config));
  expo.name = profile.name;
  expo.scheme = profile.scheme;
  expo.icon = `${assets}/icon.png`;
  expo.ios = {
    ...(expo.ios || {}),
    bundleIdentifier: profile.bundleIos,
  };
  expo.android = {
    ...(expo.android || {}),
    package: profile.packageAndroid,
    versionCode: 1,
    adaptiveIcon: {
      foregroundImage: `${assets}/adaptive-icon.png`,
      backgroundColor: profile.adaptiveColor,
    },
  };
  const firebase = process.env.TENANT_GOOGLE_SERVICES_FILE || './google-services.' + tenantKey + '.json';
  const source = path.resolve(__dirname, firebase);
  if (fs.existsSync(source)) {
    const clients = JSON.parse(fs.readFileSync(source, 'utf8')).client || [];
    if (!clients.some((c) => c.client_info?.android_client_info?.package_name === profile.packageAndroid))
      throw new Error('Firebase paket adı uyuşmuyor — ' + profile.packageAndroid);
    expo.android.googleServicesFile = firebase;
  } else {
    if (process.env.TENANT_GOOGLE_SERVICES_FILE || (process.env.EAS_BUILD_PLATFORM === 'android' &&
        process.env.EAS_BUILD_PROFILE?.endsWith('-production')))
      throw new Error('Android bildirim yapılandırması eksik — ' + profile.packageAndroid);
    delete expo.android.googleServicesFile;
  }

  expo.plugins = (expo.plugins || []).map((plugin) => {
    if (Array.isArray(plugin) && plugin[0] === 'expo-notifications') {
      return ['expo-notifications', { ...(plugin[1] || {}), color: profile.primaryColor }];
    }
    if (Array.isArray(plugin) && plugin[0] === 'expo-splash-screen') {
      return ['expo-splash-screen', { ...(plugin[1] || {}), image: `${assets}/splash.png`, backgroundColor: profile.splashColor }];
    }
    if (Array.isArray(plugin) && plugin[0] === 'expo-widgets') {
      return ['expo-widgets', { ...(plugin[1] || {}), groupIdentifier: `group.${profile.bundleIos}` }];
    }
    if (Array.isArray(plugin) && plugin[0] === 'react-native-android-widget') {
      const cfg = plugin[1] || {};
      return [
        'react-native-android-widget',
        {
          ...cfg,
          widgets: (cfg.widgets || []).map((w) => ({
            ...w,
            label: String(w.label || '').replace(/^e-İnfak/, profile.name),
          })),
        },
      ];
    }
    return plugin;
  });

  expo.extra = {
    ...(expo.extra || {}),
    tenant: tenantKey,
  };

  return expo;
};
