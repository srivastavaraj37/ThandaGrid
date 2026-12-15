import type { TranslationKey } from '../i18n/translate';

/** Firebase error code from an email sign-in to a message the family can act on. */
export function emailErrorKey(code: string): TranslationKey {
  if (/invalid-credential|wrong-password|user-not-found|invalid-login/i.test(code)) return 'signIn.errorEmailWrong';
  if (/email-already-in-use/i.test(code)) return 'signIn.errorEmailInUse';
  if (/weak-password|password-does-not-meet/i.test(code)) return 'signIn.errorPasswordShort';
  if (/invalid-email|missing-email/i.test(code)) return 'signIn.errorEmailInvalid';
  if (/user-disabled/i.test(code)) return 'signIn.errorEmailDisabled';
  if (/operation-not-allowed|admin-restricted/i.test(code)) return 'signIn.errorEmailOff';
  if (/too-many-requests/i.test(code)) return 'signIn.errorTooMany';
  return 'signIn.errorEmailNetwork';
}

/** Firebase error code from a phone sign-in to a message the family can act on. */
export function authErrorKey(code: string): TranslationKey {
  if (/invalid-phone-number|missing-phone-number/i.test(code)) return 'signIn.errorInvalidPhone';
  if (/too-many-requests|too-many-attempts/i.test(code)) return 'signIn.errorTooMany';
  if (/quota-exceeded/i.test(code)) return 'signIn.errorQuota';
  if (/operation-not-allowed|unsupported-country|region|not-configured|not-verified-on-trial/i.test(code)) return 'signIn.errorNotAllowed';
  if (/app-not-authorized|missing-client-identifier|invalid-app-credential|play.?integrity|captcha/i.test(code))
    return 'signIn.errorAppCheck';
  if (/invalid-verification-code|missing-verification-code/i.test(code)) return 'signIn.errorCodeWrong';
  if (/session-expired|code-expired|expired/i.test(code)) return 'signIn.errorCodeExpired';
  if (/network|unavailable|timeout/i.test(code)) return 'signIn.errorCodeNetwork';
  return 'signIn.errorSend';
}
