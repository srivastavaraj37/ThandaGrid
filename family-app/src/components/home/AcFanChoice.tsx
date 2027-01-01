import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';
import { useTranslation, type TranslationKey } from '@/i18n';
import { canSendFan, FAN_SPEEDS } from '@/lib/acFan';
import { haptic } from '@/lib/haptics';
import { FAN_HREF } from '@/lib/routes';
import type { Telemetry } from '@/lib/types';
import { useNow } from '@/lib/useNow';
import { useApp } from '@/state/AppProvider';
import { spacing } from '@/theme';

type Speed = '0' | '1' | '2' | '3';
const NAMES: Record<Speed, TranslationKey> = { '0': 'home.fanAuto', '1': 'home.fanLow', '2': 'home.fanMedium', '3': 'home.fanHigh' };
/** what the fan key on Home shows */
export const fanName = (telemetry: Telemetry): TranslationKey => NAMES[String(telemetry.fanSet ?? 0) as Speed];
const SHOW_ASKED_MS = 6000;

/**
 * The AC's own fan, one tap from the remote. Auto lets the puck choose; a speed stays until the family picks Auto or uses
 * their remote. With a taught remote the fan speeds are taught once; a speed not taught yet opens that page.
 */
export function AcFanChoice({ telemetry, onLeave }: { telemetry: Telemetry; onLeave: () => void }) {
  const { t } = useTranslation();
  const { fanCommand } = useApp();
  const now = useNow(1000);
  const [asked, setAsked] = useState<{ f: Speed; at: number } | null>(null);
  const known = telemetry.fanCtl;
  const usable = telemetry.acOn && !telemetry.test && (known === 1 || known === 2);
  const set = String(telemetry.fanSet ?? 0) as Speed;
  // the tapped speed shows at once; after a few seconds only what the puck says counts
  const shown = asked && now - asked.at < SHOW_ASKED_MS ? asked.f : set;
  const sent = telemetry.acFan ?? 0;
  const taughtHere = canSendFan(telemetry, Number(shown));

  const options = FAN_SPEEDS.map((f) => ({ value: String(f) as Speed, label: t(NAMES[String(f) as Speed]) }));

  const teach = (f?: Speed) => {
    onLeave(); // the sheet would stay on top of the page it opens
    router.push((f === undefined ? FAN_HREF : `${FAN_HREF as string}?f=${f}`) as typeof FAN_HREF);
  };
  const choose = (f: Speed) => {
    if (!canSendFan(telemetry, Number(f))) return teach(f);
    setAsked({ f, at: Date.now() });
    fanCommand({ type: 'FAN', f: Number(f) as 0 | 1 | 2 | 3 });
  };

  // only what the family cannot see from the buttons: why they are off, or the speed Auto uses now
  const caption: TranslationKey | null =
    known === 0
      ? 'home.fanNotPossible'
      : !telemetry.acOn
        ? 'home.fanAcOff'
        : shown === '0' && sent > 0
          ? sent === 1 ? 'puckNow.fanLow' : sent === 2 ? 'puckNow.fanMedium' : 'puckNow.fanHigh'
          : null;
  if (known === undefined) return null;

  return (
    <View style={styles.root}>
      {caption ? (
        <T variant="body" tone="muted" accessibilityLiveRegion="polite">
          {t(caption)}
        </T>
      ) : null}
      <View pointerEvents={usable ? 'auto' : 'none'} style={usable ? undefined : styles.off} accessibilityElementsHidden={!usable}>
        <SegmentedControl options={options} value={shown} onChange={choose} accessibilityLabel={t('home.acFan')} />
      </View>
      {known === 1 && taughtHere ? (
        <Button label={t('fan.open')} variant="text" onPress={() => teach()} />
      ) : null}
      {usable && !taughtHere ? (
        <Pressable
          onPress={() => {
            haptic.tap();
            teach(shown);
          }}
          accessibilityRole="button"
          hitSlop={8}
          style={styles.link}>
          <T variant="caption" tone="peach">
            {t('home.fanNotTaughtHere')}{' '}
            <T variant="caption" tone="blue">
              {t('puckNow.teachButton')}
            </T>
          </T>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { gap: spacing.md, paddingBottom: spacing.xs },
  off: { opacity: 0.4 },
  link: { minHeight: 32, justifyContent: 'center' },
});
