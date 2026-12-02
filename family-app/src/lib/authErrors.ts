import type { TranslationKey } from '../i18n/translate';

/** Firebase error code to a message the family can act on. */
export function authErrorKey(code: string): TranslationKey {
  if (/invalid-phone-number|missing-phone-number/i.test(code)) return 'signIn.errorInvalidPhone';
  if (/too-many-requests/i.test(code)) return 'signIn.errorTooMany';
  if (/quota-exceeded/i.test(code)) return 'signIn.errorQuota';
  if (/operation-not-allowed|unsupported-country|region/i.test(code)) return 'signIn.errorNotAllowed';
  if (/app-not-authorized|missing-client-identifier|invalid-app-credential|play.?integrity|captcha/i.test(code))
    return 'signIn.errorAppCheck';
  if (/invalid-verification-code|missing-verification-code/i.test(code)) return 'signIn.errorCodeWrong';
  if (/session-expired|code-expired|expired/i.test(code)) return 'signIn.errorCodeExpired';
  if (/network|unavailable|timeout/i.test(code)) return 'signIn.errorCodeNetwork';
  return 'signIn.errorSend';
}
