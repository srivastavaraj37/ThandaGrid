import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { TextField } from '@/components/ui/TextField';
import { useTranslation, type TranslationKey } from '@/i18n';
import { config } from '@/lib/config';
import { authErrorKey } from '@/lib/authErrors';
import { haptic } from '@/lib/haptics';
import { SETUP_HREF } from '@/lib/routes';
import {
  confirmPhoneCode,
  nativePhoneAuth,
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
  const canUsePhone = demoBuild || nativePhoneAuth;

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
        setAutoRead(true);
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
          <T variant="caption" tone="blue">
            {t('signIn.title')}
          </T>
          <T variant="title">{t('signIn.webOnlyTitle')}</T>
          <T variant="body" tone="muted">
            {t('signIn.webOnlyBody')}
          </T>
        </View>
        {demoButton}
      </Screen>
    );
  }

  return (
    <Screen scroll tabBar={false}>
      <View style={styles.header}>
        <T variant="caption" tone="blue">
          {t('signIn.title')}
        </T>
        <T variant="title">{step === 'phone' ? t('signIn.phoneTitle') : t('signIn.otpTitle')}</T>
        <T variant="body" tone="muted">
          {step === 'phone' ? t('signIn.phoneHint') : t('signIn.otpHint', { phone: displayPhone(phone) })}
        </T>
      </View>

      {step === 'phone' ? (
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
            variant="quiet"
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
  form: { gap: spacing.md },
  demo: { gap: spacing.xs, marginTop: spacing.xl },
  center: { textAlign: 'center' },
});
