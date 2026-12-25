import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import type { GridEvent } from '@/lib/types';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function registerForPushNotifications(): Promise<string | null> {
  try {
    const { status: existing } = await Notifications.getPermissionsAsync();
    const finalStatus =
      existing === 'granted'
        ? existing
        : (await Notifications.requestPermissionsAsync()).status;
    if (finalStatus !== 'granted') return null;

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('grid-requests', {
        name: 'Grid requests',
        importance: AndroidImportance.DEFAULT,
        description: 'Quiet requests to help the grid on hot days.',
      });
      await Notifications.setNotificationChannelAsync('comfort-override', {
        name: 'Comfort boost',
        importance: AndroidImportance.DEFAULT,
        description: 'Gentle reminder when your cooling boost ends.',
      });
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
    const token = await Notifications.getExpoPushTokenAsync(
      projectId ? { projectId } : undefined,
    );
    return token.data;
  } catch {
    return null;
  }
}

/** Turns a grid-request notification into the same shape as a Firestore event. */
export function listenForGridRequests(callback: (event: GridEvent) => void) {
  const subscription = Notifications.addNotificationReceivedListener((notification) => {
    const data = notification.request.content.data as Record<string, unknown>;
    if (data?.kind !== 'grid-request') return;
    callback({
      id: String(data.id ?? `push-${Date.now()}`),
      title: 'Grid help',
      message: String(data.message ?? ''),
      createdAt: Date.now(),
      status: 'pending',
      credits: Number(data.credits ?? 0),
    });
  });
  return () => subscription.remove();
}

/** Sends a local push notification when a new grid help request arrives. `title` and `body` are in the app's language. */
export async function notifyGridRequest(event: GridEvent, title: string, body: string): Promise<void> {
  if (Platform.OS === 'web') return;
  try {
    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        data: {
          kind: 'grid-request',
          id: event.id,
          message: event.message,
          credits: event.credits,
        },
        ...(Platform.OS === 'android' ? { channelId: 'grid-requests' } : {}),
      },
      trigger: null,
    });
  } catch {
    // Notification permissions or simulator support may be unavailable.
  }
}

/** Schedules a local push notification for when the "I feel hot" override ends. */
export async function scheduleOverrideEndNotification(overrideUntil: number): Promise<string | null> {
  if (Platform.OS === 'web') return null;
  if (overrideUntil <= Date.now()) return null;
  try {
    return await Notifications.scheduleNotificationAsync({
      content: {
        title: 'Cooling boost ended',
        body: 'Your 2-hour cooling boost has finished. Returning to your usual plan.',
        data: { kind: 'override-ended' },
        ...(Platform.OS === 'android' ? { channelId: 'comfort-override' } : {}),
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.DATE,
        date: new Date(overrideUntil),
      },
    });
  } catch {
    return null;
  }
}

/** Cancels a previously scheduled local notification (e.g. when stopping boost early). */
export async function cancelScheduledNotification(id: string | null): Promise<void> {
  if (!id || Platform.OS === 'web') return;
  try {
    await Notifications.cancelScheduledNotificationAsync(id);
  } catch {
    // Ignore if already delivered or cancelled.
  }
}
