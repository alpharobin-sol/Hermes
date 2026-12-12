// Keeps Android's force dark (MIUI and HyperOS turn it on for every app) from repainting Hermes: the app draws its own
// Night and Aurora themes.
const { withAndroidStyles, AndroidConfig } = require('expo/config-plugins')

module.exports = function withNoForceDark(config) {
  return withAndroidStyles(config, (mod) => {
    mod.modResults = AndroidConfig.Styles.assignStylesValue(mod.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:forceDarkAllowed',
      value: 'false',
    })
    return mod
  })
}
