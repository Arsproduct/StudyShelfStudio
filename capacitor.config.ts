// Lightweight, dependency-free Capacitor configuration for optional future Android APK builds.
// Pure TypeScript definition (no `@capacitor/cli` import required), so `npm run typecheck`
// and `npm run build` succeed with zero errors or warnings in PWA-only setups.

export interface StudyShelfCapacitorConfig {
  appId: string;
  appName: string;
  webDir: string;
  bundledWebRuntime?: boolean;
  server?: {
    androidScheme?: 'https' | 'http';
    cleartext?: boolean;
  };
  android?: {
    allowMixedContent?: boolean;
    backgroundColor?: string;
    captureInput?: boolean;
    webContentsDebuggingEnabled?: boolean;
  };
}

const config: StudyShelfCapacitorConfig = {
  appId: 'studio.studyshelf.app',
  appName: 'StudyShelf Studio',
  webDir: 'dist',
  bundledWebRuntime: false,
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#F5F7FB',
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
