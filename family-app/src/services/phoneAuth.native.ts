/**
 * Phone number sign-in on Android and iOS with the native Firebase SDK (React Native Firebase).
 * On Android the code is read automatically when Google Play services can (SMS Retriever, no SMS
 * permission); the code box is always there as a fallback.
 */
import {
  getAuth,
  onAuthStateChanged,
  PhoneAuthProvider,
  PhoneAuthState,
  signInWithCredential,
  signOut,
  verifyPhoneNumber,
} from '@react-native-firebase/auth';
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

/** Sends the code to an E.164 number (for example +919876543210) and reports what happens next. */
export function startPhoneVerification(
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
  const credential = PhoneAuthProvider.credential(verificationId, code);
  const result = await signInWithCredential(getAuth(), credential);
  return { uid: result.user.uid, phoneNumber: result.user.phoneNumber ?? null };
}

export async function signOutPhone(): Promise<void> {
  if (getAuth().currentUser) await signOut(getAuth());
}
