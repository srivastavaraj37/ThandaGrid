/**
 * Phone number and email sign-in on Android and iOS, one Firebase account either way (React Native Firebase).
 * Phone: our server sends and checks the SMS code with Twilio Verify and returns a Firebase custom token, so there
 * is no reCAPTCHA browser page (Firebase shows one for every app not installed from Google Play). Only while the
 * server has no Twilio keys does it fall back to Firebase's own phone sign-in.
 */
import {
  createUserWithEmailAndPassword,
  getAuth,
  getIdToken,
  onAuthStateChanged,
  PhoneAuthProvider,
  PhoneAuthState,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  verifyPhoneNumber,
} from '@react-native-firebase/auth';
import { apiUrl } from '@/lib/config';
import type { PhoneUser, VerificationHandlers, VerificationHandle } from './phoneAuth';

export type { PhoneUser, VerificationHandlers, VerificationHandle } from './phoneAuth';

/** True where real phone sign-in can run (the Android and iOS apps). */
export const nativePhoneAuth = true;

/** How long Android waits for the SMS before leaving it to the code box (seconds). */
const AUTO_READ_SECONDS = 60;

const errorCode = (error: unknown): string =>
  String((error as { code?: string } | null)?.code ?? (error as { message?: string } | null)?.message ?? 'unknown');

export function watchPhoneUser(callback: (user: PhoneUser | null) => void): () => void {
  return onAuthStateChanged(getAuth(), (user) =>
    callback(user ? { uid: user.uid, phoneNumber: user.phoneNumber ?? null } : null),
  );
}

export function currentPhoneUser(): PhoneUser | null {
  const user = getAuth().currentUser;
  return user ? { uid: user.uid, phoneNumber: user.phoneNumber ?? null } : null;
}

/** Verification ids from our server start with this; the rest is the phone number. */
const SERVER_ID = 'server:';

async function post(path: string, body: object): Promise<{ status: number; data: Record<string, string> }> {
  const url = apiUrl(path);
  if (!url) return { status: 503, data: { error: 'auth/not-configured' } };
  try {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    return { status: res.status, data: await res.json().catch(() => ({})) };
  } catch {
    return { status: 0, data: { error: 'auth/network-request-failed' } };
  }
}

/** Sends the code to an E.164 number (for example +919876543210) and reports what happens next. */
export function startPhoneVerification(
  phoneE164: string,
  forceResend: boolean,
  handlers: VerificationHandlers,
): VerificationHandle {
  let active = true;
  let firebase: VerificationHandle | null = null;
  void post('/api/otp/send', { phone: phoneE164 }).then(({ status, data }) => {
    if (!active) return;
    if (status === 200) handlers.onCodeSent(SERVER_ID + phoneE164);
    else if (data.error === 'auth/not-configured') firebase = startFirebaseVerification(phoneE164, forceResend, handlers);
    else handlers.onError(data.error || 'auth/network-request-failed');
  });
  return {
    cancel: () => {
      active = false;
      firebase?.cancel();
    },
  };
}

function startFirebaseVerification(
  phoneE164: string,
  forceResend: boolean,
  handlers: VerificationHandlers,
): VerificationHandle {
  let active = true;
  const listener = verifyPhoneNumber(getAuth(), phoneE164, AUTO_READ_SECONDS, forceResend);
  listener.on(
    'state_changed',
    (snapshot) => {
      if (!active) return;
      const id = snapshot.verificationId ?? '';
      switch (snapshot.state) {
        case PhoneAuthState.CODE_SENT:
          handlers.onCodeSent(id);
          break;
        case PhoneAuthState.AUTO_VERIFIED:
          handlers.onAutoVerified(id, snapshot.code ?? null);
          break;
        case PhoneAuthState.AUTO_VERIFY_TIMEOUT:
          handlers.onTimeout(id);
          break;
        case PhoneAuthState.ERROR:
          handlers.onError(errorCode(snapshot.error));
          break;
        default:
          break;
      }
    },
    (error) => {
      if (active) handlers.onError(errorCode(error));
    },
  );
  // the listener is also a promise; errors are already reported above
  Promise.resolve(listener).catch(() => undefined);
  return {
    cancel: () => {
      active = false;
    },
  };
}

/**
 * Signs in with the code. After Android auto-verification the code may be empty: the native SDK keeps the
 * verified credential for that verification id and uses it.
 */
export async function confirmPhoneCode(verificationId: string, code: string): Promise<PhoneUser> {
  if (verificationId.startsWith(SERVER_ID)) {
    const { status, data } = await post('/api/otp/check', { phone: verificationId.slice(SERVER_ID.length), code });
    if (status !== 200 || !data.token) {
      throw Object.assign(new Error(data.error || 'sign-in failed'), { code: data.error || 'auth/network-request-failed' });
    }
    const result = await signInWithCustomToken(getAuth(), data.token);
    return { uid: result.user.uid, phoneNumber: result.user.phoneNumber ?? null };
  }
  const credential = PhoneAuthProvider.credential(verificationId, code);
  const result = await signInWithCredential(getAuth(), credential);
  return { uid: result.user.uid, phoneNumber: result.user.phoneNumber ?? null };
}

export async function signInWithEmail(email: string, password: string): Promise<PhoneUser> {
  const { user } = await signInWithEmailAndPassword(getAuth(), email, password);
  return { uid: user.uid, phoneNumber: user.phoneNumber ?? null };
}

export async function signUpWithEmail(email: string, password: string): Promise<PhoneUser> {
  const { user } = await createUserWithEmailAndPassword(getAuth(), email, password);
  return { uid: user.uid, phoneNumber: user.phoneNumber ?? null };
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(getAuth(), email);
}

export async function signOutPhone(): Promise<void> {
  if (getAuth().currentUser) await signOut(getAuth());
}

/** The signed-in family's token for our server (refreshed by Firebase when it is old). */
export async function currentIdToken(): Promise<string | null> {
  const user = getAuth().currentUser;
  return user ? getIdToken(user) : null;
}
