import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { useTranslation } from '@/i18n';
import { emailErrorKey } from '@/lib/authErrors';
import { config } from '@/lib/config';
import { linkText } from '@/lib/linkBox';
import { puckOf } from '@/lib/rooms';
import { newLinkCode, takeLink } from '@/services/browserLink';
import { currentPhoneUser, nativePhoneAuth, sendPasswordReset, signInWithEmail, signUpWithEmail } from '@/services/phoneAuth';
import { hasPuckKey, loadPuckKeys } from '@/services/puckKeys';
import { useApp } from '@/state/AppProvider';

/**
 * The website shows this app with its own sign-in form: beside it on a laptop, before it on a phone (web/components/family-account.tsx).
 * That form has no sign-in code of its own: it calls `window.tgApp` here, and hears of changes by the event "tg-app".
 */
export function WebBridge() {
  const { t } = useTranslation();
  const { isReady, signIn, signOut, startDemo, completeWelcome, accountState, device, flags, settings, retryConnection } = useApp();
  const [linked, setLinked] = useState<string | null>(null);
  const email = currentPhoneUser()?.email ?? null;
  const puck = puckOf(device);
  const hasPuck = flags.setupDone && accountState === 'ready';

  useEffect(() => {
    void loadPuckKeys().then(() => setLinked(hasPuckKey(puck) ? puck : null));
  }, [puck, accountState]);

  const bridge = useMemo(() => {
    const enter = async (work: () => Promise<{ uid: string }>): Promise<string | null> => {
      try {
        const user = await work();
        completeWelcome();
        signIn(user.uid);
        return null;
      } catch (error) {
        return t(emailErrorKey(String((error as { code?: string }).code ?? '')));
      }
    };
    return {
      available: nativePhoneAuth && !config.useMock,
      ready: isReady,
      email,
      account: accountState,
      puck: hasPuck ? device.room : null,
      linked: linked === puck,
      demo: settings.mockMode && flags.setupDone,
      startDemo,
      signIn: (address: string, password: string) => enter(() => signInWithEmail(address, password)),
      create: (address: string, password: string) => enter(() => signUpWithEmail(address, password)),
      reset: (address: string) =>
        sendPasswordReset(address).then(
          () => null,
          (error: { code?: string }) => t(emailErrorKey(String(error.code ?? ''))),
        ),
      signOut,
      /** A new code to scan. `onLinked` runs once the phone has answered; `stop` ends the waiting. */
      link: (onLinked: () => void) => {
        const code = newLinkCode();
        if (!code) return null;
        const { modules } = QRCode.create(linkText(code), { errorCorrectionLevel: 'M' });
        let path = '';
        for (let y = 0; y < modules.size; y++) for (let x = 0; x < modules.size; x++) if (modules.get(y, x)) path += `M${x},${y}h1v1h-1z`;
        let live = true;
        const wait = async () => {
          while (live) {
            await new Promise((resolve) => setTimeout(resolve, 2000));
            if (!live || document.hidden || !(await takeLink(code)) || !live) continue;
            live = false;
            setLinked(puck);
            retryConnection();
            onLinked();
          }
        };
        void wait();
        return { path, size: modules.size, stop: () => void (live = false) };
      },
    };
  }, [t, signIn, signOut, startDemo, settings.mockMode, flags.setupDone, completeWelcome, retryConnection, isReady, email, accountState, hasPuck, device.room, puck, linked]);

  useEffect(() => {
    (window as unknown as { tgApp?: typeof bridge }).tgApp = bridge;
    if (window.parent !== window) window.parent.dispatchEvent(new Event('tg-app'));
  }, [bridge]);

  return null;
}
