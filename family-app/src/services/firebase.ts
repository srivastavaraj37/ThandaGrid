import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type { FirebaseApp } from 'firebase/app';
import type { Auth, Persistence, User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import { config, firebaseConfigured } from '@/lib/config';
import type { AppSettings, DailyStat, DayPlan, Device, GridEvent } from '@/lib/types';

let cached: { app: FirebaseApp; auth: Auth; db: Firestore } | null = null;

function createAuth(app: FirebaseApp, authSdk: typeof import('firebase/auth')): Auth {
  if (Platform.OS !== 'web') {
    const getRnPersistence = (
      authSdk as unknown as {
        getReactNativePersistence?: (storage: typeof AsyncStorage) => Persistence;
      }
    ).getReactNativePersistence;
    if (getRnPersistence) {
      try {
        return authSdk.initializeAuth(app, {
          persistence: getRnPersistence(AsyncStorage),
        });
      } catch {
        // Already initialized (e.g. Fast Refresh); fall back to getAuth.
      }
    }
  }
  return authSdk.getAuth(app);
}

/** Firebase is only initialised when a real project is configured. */
export async function getFirebase() {
  if (!firebaseConfigured) return null;
  if (cached) return cached;

  const [{ initializeApp }, authSdk, dbSdk] = await Promise.all([
    import('firebase/app'),
    import('firebase/auth'),
    import('firebase/firestore'),
  ]);
  const app = initializeApp({ ...config.firebase });
  cached = {
    app,
    auth: createAuth(app, authSdk),
    db: dbSdk.getFirestore(app) as Firestore,
  };
  return cached;
}

export function watchAuth(callback: (user: User | null) => void): () => void {
  if (!firebaseConfigured) {
    callback(null);
    return () => {};
  }
  let unsubscribe = () => {};
  let cancelled = false;
  getFirebase().then(async (fb) => {
    if (!fb || cancelled) return;
    const { onAuthStateChanged } = await import('firebase/auth');
    if (cancelled) return;
    unsubscribe = onAuthStateChanged(fb.auth, callback);
  });
  return () => {
    cancelled = true;
    unsubscribe();
  };
}

/** Resolves to null in mock mode. The sign-in screen then accepts any 6-digit code. */
export async function sendPhoneCode(phone: string) {
  const fb = await getFirebase();
  if (!fb) return null;
  const authSdk = (await import('firebase/auth')) as typeof import('firebase/auth');
  return authSdk.signInWithPhoneNumber(fb.auth, phone);
}

export async function confirmPhoneCode(confirmation: unknown, code: string) {
  const fb = await getFirebase();
  if (!fb) return null;
  const result = confirmation as { confirm: (code: string) => Promise<unknown> };
  return result.confirm(code);
}

export async function signInWithEmail(email: string, password: string): Promise<User | null> {
  const fb = await getFirebase();
  if (!fb) return null;
  const { signInWithEmailAndPassword } = await import('firebase/auth');
  const credential = await signInWithEmailAndPassword(fb.auth, email.trim(), password);
  return credential.user;
}

export async function signUpWithEmail(email: string, password: string): Promise<User | null> {
  const fb = await getFirebase();
  if (!fb) return null;
  const { createUserWithEmailAndPassword } = await import('firebase/auth');
  const credential = await createUserWithEmailAndPassword(fb.auth, email.trim(), password);
  return credential.user;
}

export async function signOutFirebase(): Promise<void> {
  const fb = await getFirebase();
  if (!fb) return;
  const { signOut } = await import('firebase/auth');
  await signOut(fb.auth);
}

export interface RemoteUserData {
  settings?: Partial<AppSettings>;
  plan?: Partial<DayPlan>;
}

export async function fetchUserDoc(uid: string): Promise<RemoteUserData | null> {
  const fb = await getFirebase();
  if (!fb) return null;
  const { doc, getDoc } = await import('firebase/firestore');
  const snap = await getDoc(doc(fb.db, 'users', uid));
  return snap.exists() ? (snap.data() as RemoteUserData) : null;
}

export async function saveUserDoc(uid: string, data: RemoteUserData): Promise<void> {
  const fb = await getFirebase();
  if (!fb) return;
  const { doc, setDoc } = await import('firebase/firestore');
  await setDoc(doc(fb.db, 'users', uid), { ...data, updatedAt: Date.now() }, { merge: true });
}

export async function fetchDevices(uid: string): Promise<Device[]> {
  const fb = await getFirebase();
  if (!fb) return [];
  const { collection, getDocs } = await import('firebase/firestore');
  const snap = await getDocs(collection(fb.db, 'users', uid, 'devices'));
  return snap.docs.map((d) => ({ ...(d.data() as Device), id: d.id }));
}

export async function saveDevice(uid: string, device: Device): Promise<void> {
  const fb = await getFirebase();
  if (!fb) return;
  const { doc, setDoc } = await import('firebase/firestore');
  await setDoc(doc(fb.db, 'users', uid, 'devices', device.id), device, { merge: true });
}

export async function deleteDevice(uid: string, deviceId: string): Promise<void> {
  const fb = await getFirebase();
  if (!fb) return;
  const { deleteDoc, doc } = await import('firebase/firestore');
  await deleteDoc(doc(fb.db, 'users', uid, 'devices', deviceId));
}

export async function fetchDailyStats(uid: string): Promise<DailyStat[]> {
  const fb = await getFirebase();
  if (!fb) return [];
  const { collection, getDocs, orderBy, query } = await import('firebase/firestore');
  const q = query(collection(fb.db, 'users', uid, 'dailyStats'), orderBy('date', 'asc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => d.data() as DailyStat);
}

export async function fetchGridEvents(uid: string): Promise<GridEvent[]> {
  const fb = await getFirebase();
  if (!fb) return [];
  const { collection, getDocs, orderBy, query } = await import('firebase/firestore');
  const q = query(collection(fb.db, 'users', uid, 'gridEvents'), orderBy('createdAt', 'desc'));
  const snap = await getDocs(q);
  return snap.docs.map((d) => ({ ...(d.data() as GridEvent), id: d.id }));
}

export async function saveGridEvent(uid: string, event: GridEvent): Promise<void> {
  const fb = await getFirebase();
  if (!fb) return;
  const { doc, setDoc } = await import('firebase/firestore');
  await setDoc(doc(fb.db, 'users', uid, 'gridEvents', event.id), event, { merge: true });
}
