import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'com.aldrenstudios.kaj',
  appName: 'KAJ',
  webDir: 'dist-android',
  backgroundColor: '#25160f',
  android: {
    path: 'android',
    // Older web views can't show the app. They get updates through Google Play.
    minWebViewVersion: 119,
  },
}
export default config
