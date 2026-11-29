import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';
import { useTranslation, type TranslationKey } from '@/i18n';
import { config, firebaseConfigured } from '@/lib/config';
import { haptic } from '@/lib/haptics';
import {
  confirmPhoneCode,
  sendPhoneCode,
  signInWithEmail,
  signUpWithEmail,
} from '@/services/firebase';
import { useApp } from '@/state/AppProvider';
import { spacing } from '@/theme';
import { SETUP_HREF } from '@/lib/routes';

function phoneError(raw: string): TranslationKey | null {
  if (!raw.trim()) return 'signIn.errorEmpty';
  if (/[^\d\s()+-]/.test(raw)) return 'signIn.errorDigits';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return 'signIn.errorShort';
  if (digits.length > 10) return 'signIn.errorLong';
  return null;
}

function otpErrorKey(error: unknown): TranslationKey {
  const code = (error as { code?: string } | null)?.code ?? '';
  if (/expired/i.test(code)) return 'signIn.errorCodeExpired';
  if (/network|unavailable|timeout/i.test(code)) return 'signIn.errorCodeNetwork';
  return 'signIn.errorCodeWrong';
}

function displayPhone(phone: string): string {
  return phone.length === 10 ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

export default function SignInScreen() {
  const { t } = useTranslation();
  const { signIn, flags, settings } = useApp();
  const liveFirebase = firebaseConfigured && !settings.mockMode;
  const [method, setMethod] = useState<'phone' | 'email'>(liveFirebase ? 'email' : 'phone');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const confirmationRef = useRef<unknown>(null);
  const verifyingRef = useRef(false);

  const handleEmailAuth = async () => {
    const trimmed = email.trim();
    if (!trimmed.includes('@') || password.length < 6) {
      setError('Enter a valid email and a password of at least 6 characters.');
      return;
    }
    setSending(true);
    setError(null);
    try {
      if (liveFirebase) {
        if (createAccount) {
          await signUpWithEmail(trimmed, password);
        } else {
          await signInWithEmail(trimmed, password);
        }
      }
      haptic.confirm();
      signIn();
      router.replace(flags.setupDone ? '/' : SETUP_HREF);
    } catch (authError) {
      const codeStr = (authError as { code?: string } | null)?.code ?? '';
      if (/invalid-credential|wrong-password|user-not-found/i.test(codeStr)) {
        setError('Incorrect email or password.');
      } else if (/email-already-in-use/i.test(codeStr)) {
        setError('An account with this email already exists. Try signing in.');
      } else if (/weak-password/i.test(codeStr)) {
        setError('Password must be at least 6 characters.');
      } else if (/invalid-email/i.test(codeStr)) {
        setError('Please enter a valid email address.');
      } else if (/operation-not-allowed/i.test(codeStr)) {
        setError('Email/Password sign-in is not enabled in Firebase Console.');
      } else {
        setError(
          codeStr
            ? `Could not sign in (${codeStr}).`
            : 'Could not sign in. Check your connection and try again.',
        );
      }
    } finally {
      setSending(false);
    }
  };

  const handleSend = async () => {
    const invalid = phoneError(phone);
    if (invalid) {
      setError(t(invalid));
      return;
    }
    const digits = phone.replace(/\D/g, '');
    setSending(true);
    setError(null);
    try {
      if (liveFirebase && Platform.OS !== 'web') {
        setError('Phone OTP requires Web reCAPTCHA. Switch to Email above to sign in with Firebase.');
        return;
      }
      const confirmation = await sendPhoneCode(`+91${digits}`);
      confirmationRef.current = confirmation;
      setPhone(digits);
      setCode('');
      setStep('code');
      haptic.confirm();
    } catch {
      setError(t('signIn.errorSend'));
    } finally {
      setSending(false);
    }
  };

  const handleCodeChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    setError(null);
    if (digits.length !== 6 || verifyingRef.current) return;

    verifyingRef.current = true;
    setVerifying(true);
    void (async () => {
      try {
        await confirmPhoneCode(confirmationRef.current, digits);
        haptic.confirm();
        signIn();
        router.replace(flags.setupDone ? '/' : SETUP_HREF);
      } catch (sendError) {
        setError(t(otpErrorKey(sendError)));
        setCode('');
        verifyingRef.current = false;
      } finally {
        setVerifying(false);
      }
    })();
  };

  const handleResend = async () => {
    confirmationRef.current = null;
    setCode('');
    setError(null);
    await handleSend();
  };

  return (
    <Screen scroll tabBar={false}>
      <View style={styles.header}>
        <T variant="caption" tone="blue">
          {t('signIn.title')}
        </T>
        <T variant="title">
          {method === 'email'
            ? createAccount
              ? 'Create your account'
              : 'Sign in with email'
            : step === 'phone'
              ? t('signIn.phoneTitle')
              : t('signIn.otpTitle')}
        </T>
        <T variant="body" tone="muted">
          {method === 'email'
            ? 'Sync your pucks, savings, and grid help history.'
            : step === 'phone'
              ? t('signIn.phoneHint')
              : t('signIn.otpHint', { phone: displayPhone(phone) })}
        </T>
        <SegmentedControl
          options={[
            { value: 'phone', label: 'Phone' },
            { value: 'email', label: 'Email' },
          ]}
          value={method}
          onChange={(next) => {
            setMethod(next);
            setError(null);
          }}
          accessibilityLabel="Sign in method"
        />
      </View>

      {method === 'email' ? (
        <View style={styles.form}>
          <TextField
            label="Email"
            placeholder="you@example.com"
            value={email}
            onChangeText={(v) => {
              setEmail(v);
              setError(null);
            }}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect={false}
          />
          <TextField
            label="Password"
            placeholder="At least 6 characters"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setError(null);
            }}
            secureTextEntry
            textContentType={createAccount ? 'newPassword' : 'password'}
            autoComplete={createAccount ? 'password-new' : 'password'}
            error={error}
            returnKeyType="done"
            onSubmitEditing={() => void handleEmailAuth()}
          />
          <Button
            label={sending ? 'Signing in…' : createAccount ? 'Create account' : 'Sign in'}
            onPress={() => void handleEmailAuth()}
            disabled={sending}
            fullWidth
          />
          <Button
            label={createAccount ? 'Already have an account? Sign in' : 'New here? Create an account'}
            variant="quiet"
            fullWidth
            disabled={sending}
            onPress={() => {
              setCreateAccount((v) => !v);
              setError(null);
            }}
          />
        </View>
      ) : step === 'phone' ? (
        <View style={styles.form}>
          <TextField
            label={t('signIn.phoneLabel')}
            placeholder={t('signIn.phonePlaceholder')}
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            maxLength={12}
            error={error}
            returnKeyType="done"
            onSubmitEditing={() => void handleSend()}
          />
          <Button
            label={sending ? t('signIn.sendingCode') : t('signIn.phoneContinue')}
            onPress={() => void handleSend()}
            disabled={sending}
            fullWidth
          />
          {config.useMock ? (
            <T variant="caption" tone="muted">
              {t('signIn.mockNote')}
            </T>
          ) : null}
        </View>
      ) : (
        <View style={styles.form}>
          <TextField
            label={t('signIn.otpLabel')}
            placeholder={t('signIn.otpPlaceholder')}
            value={code}
            onChangeText={handleCodeChange}
            keyboardType="number-pad"
            textContentType="oneTimeCode"
            maxLength={6}
            error={error}
            hint={verifying ? t('signIn.otpChecking') : undefined}
          />
          {config.useMock ? (
            <T variant="caption" tone="muted">
              {t('signIn.mockNote')}
            </T>
          ) : null}
          <Button
            label={t('signIn.resend')}
            variant="quiet"
            fullWidth
            disabled={sending || verifying}
            onPress={() => void handleResend()}
          />
          <Button
            label={t('signIn.changeNumber')}
            variant="quiet"
            fullWidth
            disabled={sending || verifying}
            onPress={() => {
              setStep('phone');
              setCode('');
              setError(null);
              confirmationRef.current = null;
            }}
          />
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.md, marginTop: spacing.xl },
  form: { gap: spacing.lg, marginTop: spacing.xxl },
});
