import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "in.thandagrid.app",
  appName: "ThandaGrid DISCOM",
  webDir: "out",
  android: {
    // the web build is bundled in the APK; API calls go to NEXT_PUBLIC_API_BASE (the deployed site)
    allowMixedContent: false,
  },
  server: {
    androidScheme: "https",
  },
  plugins: {
    PushNotifications: {
      presentationOptions: ["badge", "sound", "alert"],
    },
    SplashScreen: {
      launchShowDuration: 800,
      backgroundColor: "#0E5E45",
      showSpinner: false,
    },
  },
};

export default config;
