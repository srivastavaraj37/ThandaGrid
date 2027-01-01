import { useState } from 'react';
import { router } from 'expo-router';
import { AcForm } from '@/components/setup/AcForm';
import { SetupScreen } from '@/components/setup/SetupScreen';
import { Button } from '@/components/ui/Button';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import type { AcInfo } from '@/lib/ownSavings';
import { roomId } from '@/lib/rooms';
import { useApp } from '@/state/AppProvider';
import { useSetup } from '@/state/SetupProvider';

/** Which AC is in this room. Only for a better estimate of their saving, so it can always be skipped. */
export default function SetupAcScreen() {
  const { t } = useTranslation();
  const { deviceId, room, setAc } = useSetup();
  const { devices } = useApp();
  // setting up a room again: what they told before is still there
  const known = devices.find((d) => d.id === (deviceId && room !== null ? roomId(deviceId, room) : deviceId))?.ac;
  const [ac, change] = useState<AcInfo>(known ?? {});
  const told = Object.values(ac).some((v) => v !== undefined);

  const next = (value: AcInfo | null) => {
    setAc(value);
    haptic.confirm();
    router.push('/setup/name');
  };

  return (
    <SetupScreen
      step={6}
      title={t('ac.title')}
      body={t('ac.body')}
      footer={
        // one button, always in view: it skips until something was picked
        <Button label={t(told ? 'ac.next' : 'ac.skip')} variant={told ? 'blue' : 'quiet'} fullWidth onPress={() => next(told ? ac : null)} />
      }>
      <AcForm value={ac} onChange={change} />
    </SetupScreen>
  );
}
