import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Logo } from '@/components/ui/Logo';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';
import { useTranslation, type TranslationKey } from '@/i18n';
import { config } from '@/lib/config';
import { authErrorKey, emailErrorKey } from '@/lib/authErrors';
import { haptic } from '@/lib/haptics';
import { SETUP_HREF } from '@/lib/routes';
import {
  confirmPhoneCode,
  nativePhoneAuth,
  sendPasswordReset,
  signInWithEmail,
  signUpWithEmail,
  startPhoneVerification,
  type VerificationHandle,
} from '@/services/phoneAuth';
import { useApp } from '@/state/AppProvider';
import { spacing } from '@/theme';

/** Seconds before "Send a new code" can be pressed again. */
const RESEND_SECONDS = 60;

function phoneError(raw: string): TranslationKey | null {
  if (!raw.trim()) return 'signIn.errorEmpty';
  if (/[^\d\s()+-]/.test(raw)) return 'signIn.errorDigits';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return 'signIn.errorShort';
  if (digits.length > 10) return 'signIn.errorLong';
  if (!/^[6-9]/.test(digits)) return 'signIn.errorNotMobile';
  return null;
}

function displayPhone(phone: string): string {
  return phone.length === 10 ? `+91 ${phone.slice(0, 5)} ${phone.slice(5)}` : phone;
}

export default function SignInScreen() {
  const { t } = useTranslation();
  const { signIn, startDemo, flags } = useApp();
  // the demo build accepts any number and code; the web copy cannot use native phone sign-in
  const demoBuild = config.useMock;
  const onWeb = Platform.OS === 'web' && !demoBuild;
  // on a laptop the website has its own form beside the phone: not a second one inside it
  const besideForm = onWeb && nativePhoneAuth && window.parent !== window;
  const canUsePhone = demoBuild || (nativePhoneAuth && !besideForm);

  const [method, setMethod] = useState<'phone' | 'email'>('email');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [creating, setCreating] = useState(false);
  const [emailBusy, setEmailBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [sending, setSending] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [autoRead, setAutoRead] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const verificationIdRef = useRef<string | null>(null);
  const handleRef = useRef<VerificationHandle | null>(null);
  const verifyingRef = useRef(false);

  useEffect(() => () => handleRef.current?.cancel(), []);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const finish = (uid?: string) => {
    haptic.confirm();
    signIn(uid);
    router.replace(flags.setupDone ? '/' : SETUP_HREF);
  };

  const confirm = async (verificationId: string, value: string) => {
    if (verifyingRef.current) return;
    verifyingRef.current = true;
    setVerifying(true);
    setError(null);
    try {
      const user = await confirmPhoneCode(verificationId, value);
      finish(user.uid);
    } catch (confirmError) {
      const codeStr = String((confirmError as { code?: string } | null)?.code ?? '');
      setError(t(authErrorKey(codeStr)));
      setCode('');
      setAutoRead(false);
    } finally {
      verifyingRef.current = false;
      setVerifying(false);
    }
  };

  const send = (digits: string, forceResend: boolean) => {
    if (demoBuild) {
      // demo build: no SMS, any 6-digit code works
      setPhone(digits);
      setCode('');
      setStep('code');
      setResendIn(RESEND_SECONDS);
      return;
    }
    handleRef.current?.cancel();
    setSending(true);
    setError(null);
    handleRef.current = startPhoneVerification(`+91${digits}`, forceResend, {
      onCodeSent: (verificationId) => {
        verificationIdRef.current = verificationId;
        setPhone(digits);
        setCode('');
        setStep('code');
        setSending(false);
        setAutoRead(!verificationId.startsWith('server:')); // our server's SMS is not read by Firebase
        setResendIn(RESEND_SECONDS);
        haptic.confirm();
      },
      onAutoVerified: (verificationId, autoCode) => {
        verificationIdRef.current = verificationId;
        setSending(false);
        if (autoCode) setCode(autoCode);
        void confirm(verificationId, autoCode ?? '');
      },
      onTimeout: () => setAutoRead(false),
      onError: (codeStr) => {
        console.warn('[sign-in] phone:', codeStr);
        setSending(false);
        setAutoRead(false);
        setError(t(authErrorKey(codeStr)));
      },
    });
  };

  const handleSend = () => {
    const invalid = phoneError(phone);
    if (invalid) {
      setError(t(invalid));
      return;
    }
    send(phone.replace(/\D/g, ''), false);
  };

  const validEmail = () => {
    const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
    if (!ok) setError(t('signIn.errorEmailInvalid'));
    return ok;
  };

  const runEmail = async (work: () => Promise<void>) => {
    if (emailBusy) return;
    setEmailBusy(true);
    setError(null);
    setNotice(null);
    try {
      await work();
    } catch (emailError) {
      const codeStr = String((emailError as { code?: string } | null)?.code ?? '');
      console.warn('[sign-in] email:', codeStr);
      setError(t(emailErrorKey(codeStr)));
    } finally {
      setEmailBusy(false);
    }
  };

  const handleEmail = () => {
    if (!validEmail()) return;
    if (password.length < 6) {
      setError(t('signIn.errorPasswordShort'));
      return;
    }
    void runEmail(async () => {
      if (demoBuild) {
        finish();
        return;
      }
      const user = await (creating ? signUpWithEmail : signInWithEmail)(email.trim(), password);
      finish(user.uid);
    });
  };

  const handleForgot = () => {
    if (!validEmail()) return;
    void runEmail(async () => {
      if (!demoBuild) await sendPasswordReset(email.trim());
      setNotice(t('signIn.resetSent'));
    });
  };

  const handleCodeChange = (raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 6);
    setCode(digits);
    setError(null);
    if (digits.length !== 6) return;
    if (demoBuild) {
      finish();
      return;
    }
    if (verificationIdRef.current) void confirm(verificationIdRef.current, digits);
  };

  const demoButton = (
    <View style={styles.demo}>
      <Button
        label={t('signIn.tryDemo')}
        variant={canUsePhone ? 'quiet' : 'blue'}
        fullWidth
        onPress={() => {
          haptic.tap();
          startDemo();
          router.replace('/');
        }}
      />
      <T variant="caption" tone="muted" style={styles.center}>
        {t('signIn.tryDemoNote')}
      </T>
    </View>
  );

  if (!canUsePhone) {
    // the website copy (/home): explain, and let visitors explore with the demo puck
    return (
      <Screen scroll tabBar={false}>
        <View style={styles.header}>
          <View style={styles.logo}>
            <Logo />
          </View>
          <T variant="caption" tone="blue">
            {t('signIn.title')}
          </T>
          <T variant="title">{t(besideForm ? 'signIn.besideTitle' : 'signIn.webOnlyTitle')}</T>
          <T variant="body" tone="muted">
            {t(besideForm ? 'signIn.besideBody' : 'signIn.webOnlyBody')}
          </T>
        </View>
        {demoButton}
      </Screen>
    );
  }

  return (
    <Screen scroll tabBar={false}>
      <View style={styles.header}>
        <View style={styles.logo}>
          <Logo />
        </View>
        <T variant="caption" tone="blue">
          {t('signIn.title')}
        </T>
        <T variant="title">
          {method === 'email'
            ? t(creating ? 'signIn.emailNewTitle' : 'signIn.emailTitle')
            : t(step === 'phone' ? 'signIn.phoneTitle' : 'signIn.otpTitle')}
        </T>
        <T variant="body" tone="muted">
          {method === 'email' ? t('signIn.emailHint') : step === 'phone' ? t('signIn.phoneHint') : t('signIn.otpHint', { phone: displayPhone(phone) })}
        </T>
      </View>

      {step === 'phone' && !onWeb ? (
        <View style={styles.method}>
          <SegmentedControl
            options={[
              { value: 'email', label: t('signIn.methodEmail') },
              { value: 'phone', label: t('signIn.methodPhone') },
            ]}
            value={method}
            onChange={(next) => {
              // an SMS still on its way must not switch the screen back to the code box
              handleRef.current?.cancel();
              setSending(false);
              setMethod(next);
              setError(null);
              setNotice(null);
            }}
            accessibilityLabel={t('signIn.methodLabel')}
          />
        </View>
      ) : null}

      {method === 'email' ? (
        <View style={styles.form}>
          <TextField
            label={t('signIn.emailLabel')}
            placeholder="name@example.com"
            value={email}
            onChangeText={(value) => {
              setEmail(value);
              setError(null);
            }}
            keyboardType="email-address"
            textContentType="emailAddress"
            autoComplete="email"
            error={error === t('signIn.errorEmailInvalid') ? error : null}
          />
          <TextField
            label={t('signIn.passwordLabel')}
            placeholder={t('signIn.passwordPlaceholder')}
            value={password}
            onChangeText={(value) => {
              setPassword(value);
              setError(null);
            }}
            secureTextEntry
            textContentType={creating ? 'newPassword' : 'password'}
            autoComplete={creating ? 'new-password' : 'current-password'}
            error={error === t('signIn.errorEmailInvalid') ? null : error}
            hint={notice ?? undefined}
            returnKeyType="done"
            onSubmitEditing={handleEmail}
          />
          <Button
            label={t(emailBusy ? 'signIn.emailWorking' : creating ? 'signIn.emailCreate' : 'signIn.emailSignIn')}
            onPress={handleEmail}
            disabled={emailBusy}
            fullWidth
          />
          <Button
            label={t(creating ? 'signIn.emailToSignIn' : 'signIn.emailToCreate')}
            variant="quiet"
            fullWidth
            disabled={emailBusy}
            onPress={() => {
              setCreating((value) => !value);
              setError(null);
              setNotice(null);
            }}
          />
          {creating ? null : (
            <Button
              label={t('signIn.forgotPassword')}
              variant="text"
              fullWidth
              disabled={emailBusy}
              onPress={handleForgot}
            />
          )}
        </View>
      ) : step === 'phone' ? (
        <View style={styles.form}>
          <TextField
            label={t('signIn.phoneLabel')}
            placeholder={t('signIn.phonePlaceholder')}
            value={phone}
            onChangeText={(value) => {
              setPhone(value);
              setError(null);
            }}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            maxLength={12}
            error={error}
            returnKeyType="done"
            onSubmitEditing={handleSend}
          />
          <Button
            label={sending ? t('signIn.sendingCode') : t('signIn.phoneContinue')}
            onPress={handleSend}
            disabled={sending}
            fullWidth
          />
          {demoBuild ? (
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
            autoComplete="sms-otp"
            maxLength={6}
            error={error}
            hint={
              verifying
                ? t('signIn.otpChecking')
                : autoRead
                  ? t('signIn.autoReading')
                  : undefined
            }
            editable={!verifying}
          />
          {demoBuild ? (
            <T variant="caption" tone="muted">
              {t('signIn.mockNote')}
            </T>
          ) : null}
          <Button
            label={resendIn > 0 ? t('signIn.resendIn', { seconds: resendIn }) : t('signIn.resend')}
            variant="quiet"
            fullWidth
            disabled={sending || verifying || resendIn > 0}
            onPress={() => send(phone, true)}
          />
          <Button
            label={t('signIn.changeNumber')}
            variant="text"
            fullWidth
            disabled={verifying}
            onPress={() => {
              handleRef.current?.cancel();
              verificationIdRef.current = null;
              setStep('phone');
              setCode('');
              setError(null);
              setAutoRead(false);
              setResendIn(0);
            }}
          />
        </View>
      )}

      {demoButton}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: spacing.sm, marginBottom: spacing.xl },
  logo: { marginBottom: spacing.lg },
  form: { gap: spacing.md },
  method: { marginBottom: spacing.lg },
  demo: { gap: spacing.xs, marginTop: spacing.xl },
  center: { textAlign: 'center' },
});
