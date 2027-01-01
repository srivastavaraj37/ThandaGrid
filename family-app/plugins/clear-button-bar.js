// Android puts a grey strip behind the three-button bar of its own accord; the app draws its page there itself.
const { withAndroidStyles, AndroidConfig } = require('expo/config-plugins');

module.exports = (config) =>
  withAndroidStyles(config, (c) => {
    c.modResults = AndroidConfig.Styles.assignStylesValue(c.modResults, {
      add: true,
      parent: AndroidConfig.Styles.getAppThemeGroup(),
      name: 'android:enforceNavigationBarContrast',
      value: 'false',
    });
    return c;
  });
