import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: process.argv.includes('ios')
    ? 'com.hamsterbase.hamsterbase-mobile'
    : 'com.hamsterbase.hamsterbase_mobile',
  appName: 'HamsterBase',
  webDir: 'dist-mobile',
  server: { hostname: 'localhost', androidScheme: 'https', iosScheme: 'capacitor' },
  ios: { contentInset: 'never', preferredContentMode: 'mobile' },
  loggingBehavior: 'none',
  plugins: { CapacitorHttp: { enabled: false } },
};

export default config;
