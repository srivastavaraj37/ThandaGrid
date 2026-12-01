"use client";

// Runs once per page: registers the service worker on the website, and on the Android app (Capacitor) sets up
// push notifications. Tapping a notification opens the screen named in its "route".

import { useEffect } from "react";
import { apiUrl, config } from "@/lib/config";

/** Static export uses folders with index.html, so "/home?help=1" must become "/home/?help=1" in the app. */
function appRoute(route: string): string {
  return route.replace(/^\/([\w-]+)(\?|$)/, "/$1/$2");
}

export function AppRuntime({ role }: { role?: "family" | "discom" }) {
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { Capacitor } = await import("@capacitor/core");
      if (!Capacitor.isNativePlatform()) {
        if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
          navigator.serviceWorker.register("/sw.js").catch(() => {});
        }
        return;
      }
      // The Android build of this site is the DISCOM app (the family app is ThandaGrid_main/mobile): open on the dashboard.
      if (window.location.pathname === "/" || window.location.pathname === "/index.html") {
        window.location.replace("/discom/");
        return;
      }
      if (!role || process.env.NEXT_PUBLIC_PUSH_ENABLED !== "1") return;
      const { PushNotifications } = await import("@capacitor/push-notifications");
      await PushNotifications.createChannel({ id: "alerts", name: "Alerts", description: "DISCOM requests and feeder alerts", importance: 5, visibility: 1 }).catch(() => {});
      await PushNotifications.removeAllListeners();
      await PushNotifications.addListener("registration", (t) => {
        void fetch(apiUrl("/api/push/register"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: t.value, role, feeder: config.deviceFeeder }),
        }).catch(() => {});
      });
      await PushNotifications.addListener("pushNotificationActionPerformed", (a) => {
        const route = (a.notification.data as { route?: string } | undefined)?.route;
        if (route && route.startsWith("/")) window.location.href = appRoute(route);
      });
      const perm = await PushNotifications.checkPermissions();
      const granted = perm.receive === "granted" || (await PushNotifications.requestPermissions()).receive === "granted";
      if (granted && !cancelled) await PushNotifications.register();
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [role]);
  return null;
}
