/**
 * Phone sign-in, web version. Native phone sign-in needs the Android (or iOS) app; the website copy of the
 * family app at /home has no native Firebase, so it offers the demo puck instead. The phone build uses
 * phoneAuth.native.ts (Metro picks the .native file on Android and iOS).
 */

export interface PhoneUser {
  uid: string;
  phoneNumber: string | null;
}

export interface VerificationHandlers {
  /** the SMS is on its way; show the code box */
  onCodeSent: (verificationId: string) => void;
  /** Android read the code itself (code can be null for instant verification) */
  onAutoVerified: (verificationId: string, code: string | null) => void;
  /** Android stopped waiting for the SMS; the code box stays */
  onTimeout: (verificationId: string) => void;
  /** a Firebase error code such as auth/invalid-phone-number */
  onError: (code: string) => void;
}

export interface VerificationHandle {
  cancel: () => void;
}

export const nativePhoneAuth: boolean = false;

export function watchPhoneUser(_callback: (user: PhoneUser | null) => void): () => void {
  return () => undefined;
}

export function currentPhoneUser(): PhoneUser | null {
  return null;
}

export function startPhoneVerification(
  _phoneE164: string,
  _forceResend: boolean,
  handlers: VerificationHandlers,
): VerificationHandle {
  handlers.onError('auth/unsupported-platform');
  return { cancel: () => undefined };
}

export async function confirmPhoneCode(_verificationId: string, _code: string): Promise<PhoneUser> {
  throw Object.assign(new Error('Phone sign-in needs the Android app'), { code: 'auth/unsupported-platform' });
}

const needsApp = () =>
  Object.assign(new Error('Sign-in needs the Android app'), { code: 'auth/unsupported-platform' });

export async function signInWithEmail(_email: string, _password: string): Promise<PhoneUser> {
  throw needsApp();
}

export async function signUpWithEmail(_email: string, _password: string): Promise<PhoneUser> {
  throw needsApp();
}

export async function sendPasswordReset(_email: string): Promise<void> {
  throw needsApp();
}

export async function signOutPhone(): Promise<void> {}

/** The signed-in family's token for our server; null where there is no phone sign-in. */
export async function currentIdToken(): Promise<string | null> {
  return null;
}
