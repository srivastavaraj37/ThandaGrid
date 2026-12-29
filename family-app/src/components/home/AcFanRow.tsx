import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';
import { useTranslation, type TranslationKey } from '@/i18n';
import { canSendFan } from '@/lib/acFan';
import { haptic } from '@/lib/haptics';
import { FAN_HREF } from '@/lib/routes';
import type { Telemetry } from '@/lib/types';
import { useNow } from '@/lib/useNow';
import { useApp } from '@/state/AppProvider';
import { spacing } from '@/theme';

type Speed = '0' | '1' | '2' | '3';
const SHOW_ASKED_MS = 6000;

/**
 * The AC's own fan, beside the temperature. Auto lets the puck choose; a speed stays until the family picks Auto or uses
 * their remote. A taught remote can only send speeds it was taught, so an unknown one opens its single teaching press.
 */
export function AcFanRow({ telemetry }: { telemetry: Telemetry }) {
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

  const options: { value: Speed; label: string }[] = [
    { value: '0', label: t('home.fanAuto') },
    { value: '1', label: t('home.fanLow') },
    ...(known === 1 ? [] : [{ value: '2' as const, label: t('home.fanMedium') }]),
    { value: '3', label: t('home.fanHigh') },
  ];

  const teach = (f: Speed) => router.push(`${FAN_HREF as string}?t=${telemetry.setTemp}&f=${f}` as typeof FAN_HREF);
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
      <View style={styles.text}>
        <T variant="section">{t('home.acFan')}</T>
        {caption ? (
          <T variant="caption" tone="muted" accessibilityLiveRegion="polite">
            {t(caption)}
          </T>
        ) : null}
      </View>
      <View pointerEvents={usable ? 'auto' : 'none'} style={usable ? undefined : styles.off} accessibilityElementsHidden={!usable}>
        <SegmentedControl options={options} value={shown} onChange={choose} accessibilityLabel={t('home.acFan')} />
      </View>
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
            {t('home.fanNotTaughtHere', { temp: telemetry.setTemp })}{' '}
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
  root: { paddingVertical: spacing.xs, gap: spacing.sm },
  text: { gap: 2 },
  off: { opacity: 0.4 },
  link: { minHeight: 32, justifyContent: 'center' },
});
