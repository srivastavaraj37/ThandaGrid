/**
 * Sign-in on the website copy of the family app: email and password on the same Firebase accounts as the phone app,
 * through Firebase's own web address, so no extra library is loaded. Sign-in with a code by SMS needs the phone app.
 * The phone build uses phoneAuth.native.ts (Metro picks the .native file on Android and iOS).
 */
import { config } from '@/lib/config';

export interface PhoneUser {
  uid: string;
  phoneNumber: string | null;
  email?: string | null;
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

/** True where real sign-in can run. On the website: once the site has its Firebase key, and never in the demo build. */
export const nativePhoneAuth: boolean = !config.useMock && config.firebase.apiKey.length > 0;

/** The website's pages read this name too (components/site/site-header.tsx). */
const SESSION = 'tg.web.session';
interface Session {
  uid: string;
  email: string;
  refresh: string;
}

let session: Session | null = null;
let read = false;
let token: { value: string; until: number } | null = null;
let refreshing: Promise<string | null> | null = null;
const watchers = new Set<(user: PhoneUser | null) => void>();

function current(): Session | null {
  if (!read && typeof localStorage !== 'undefined') {
    read = true;
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION) ?? 'null') as Session | null;
      session = nativePhoneAuth && saved?.uid && saved.refresh ? saved : null;
    } catch {
      session = null;
    }
  }
  return session;
}

const userOf = (s: Session | null): PhoneUser | null => (s ? { uid: s.uid, phoneNumber: null, email: s.email } : null);

export function watchPhoneUser(callback: (user: PhoneUser | null) => void): () => void {
  watchers.add(callback);
  callback(currentPhoneUser());
  return () => watchers.delete(callback);
}

export function currentPhoneUser(): PhoneUser | null {
  return userOf(current());
}

const fail = (code: string) => Object.assign(new Error(code), { code });

/** Firebase's own names for what went wrong, in the form the app already knows. */
const CODES: Record<string, string> = {
  INVALID_LOGIN_CREDENTIALS: 'auth/invalid-credential',
  EMAIL_NOT_FOUND: 'auth/user-not-found',
  INVALID_PASSWORD: 'auth/wrong-password',
  EMAIL_EXISTS: 'auth/email-already-in-use',
  WEAK_PASSWORD: 'auth/weak-password',
  INVALID_EMAIL: 'auth/invalid-email',
  USER_DISABLED: 'auth/user-disabled',
  OPERATION_NOT_ALLOWED: 'auth/operation-not-allowed',
  TOO_MANY_ATTEMPTS_TRY_LATER: 'auth/too-many-requests',
};

async function ask(action: string, body: object): Promise<Record<string, string>> {
  if (!nativePhoneAuth) throw fail('auth/unsupported-platform');
  let res: Response;
  try {
    res = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:${action}?key=${config.firebase.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw fail('auth/network-request-failed');
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, string> & { error?: { message?: string } };
  if (res.ok) return data;
  throw fail(CODES[String(data.error?.message ?? '').split(/[ :]/)[0]] ?? 'auth/network-request-failed');
}

async function enter(action: 'signInWithPassword' | 'signUp', email: string, password: string): Promise<PhoneUser> {
  const data = await ask(action, { email, password, returnSecureToken: true });
  read = true;
  session = { uid: data.localId, email: data.email, refresh: data.refreshToken };
  token = { value: data.idToken, until: Date.now() + (Number(data.expiresIn) - 120) * 1000 };
  localStorage.setItem(SESSION, JSON.stringify(session));
  const user = userOf(session)!;
  watchers.forEach((w) => w(user));
  return user;
}

export const signInWithEmail = (email: string, password: string) => enter('signInWithPassword', email, password);
export const signUpWithEmail = (email: string, password: string) => enter('signUp', email, password);

export async function sendPasswordReset(email: string): Promise<void> {
  await ask('sendOobCode', { requestType: 'PASSWORD_RESET', email });
}

/** Signing out leaves nothing of this home in the browser: its rooms, its readings and the puck's key go too. */
export async function signOutPhone(): Promise<void> {
  if (!current()) return;
  session = null;
  token = null;
  Object.keys(localStorage)
    .filter((k) => k.startsWith('tg.'))
    .forEach((k) => localStorage.removeItem(k));
  window.location.replace('/family/');
}

/** The signed-in family's token for our server, renewed when it is old. */
export async function currentIdToken(): Promise<string | null> {
  const s = current();
  if (!s) return null;
  if (token && token.until > Date.now()) return token.value;
  refreshing ??= (async () => {
    const res = await fetch(`https://securetoken.googleapis.com/v1/token?key=${config.firebase.apiKey}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: s.refresh }).toString(),
    });
    if (res.status === 400 && /TOKEN_EXPIRED|INVALID_REFRESH_TOKEN|USER_DISABLED|USER_NOT_FOUND/.test(await res.text())) {
      // the password was changed, or the account is gone: sign in again
      await signOutPhone();
      return null;
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { id_token: string; expires_in: string };
    token = { value: data.id_token, until: Date.now() + (Number(data.expires_in) - 120) * 1000 };
    return token.value;
  })()
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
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
  throw fail('auth/unsupported-platform');
}
