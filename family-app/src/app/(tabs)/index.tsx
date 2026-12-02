import { useEffect } from 'react';
import { Link } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTabBarSpace } from '@/lib/useTabBarSpace';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { useApp } from '@/state/AppProvider';
import { config } from '@/lib/config';
import { homeReadingState } from '@/lib/liveState';
import { useTranslation } from '@/i18n';
import { useNow } from '@/lib/useNow';
import {
  formatAgo,
  formatClock,
  fromDisplayTemp,
  statusLine,
  toDisplayTemp,
  warmth,
} from '@/lib/format';
import { T } from '@/components/ui/T';
import { TemperatureHero } from '@/components/home/TemperatureHero';
import { PowerToggle } from '@/components/home/PowerToggle';
import { TemperatureStepper } from '@/components/home/TemperatureStepper';
import { FanSelector } from '@/components/home/FanSelector';
import { ComfortButton } from '@/components/home/ComfortButton';
import { GridRequestSheet } from '@/components/home/GridRequestSheet';

export default function HomeScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const tabBarSpace = useTabBarSpace();
  const {
    device,
    telemetry,
    connection,
    connectionError,
    settings,
    pendingGridEvent,
    activeGridHelp,
    setPower,
    setSetTemp,
    boostComfort,
    respondToGrid,
    updateSettings,
  } = useApp();
  const { t, language } = useTranslation();
  const now = useNow();
  const reduced = useReducedMotion();
  const targetBlend = warmth(telemetry.temp);
  const blend = useSharedValue(targetBlend);

  // The signature: one gentle blend between cool blue and warm peach.
  useEffect(() => {
    blend.value = reduced ? targetBlend : withTiming(targetBlend, { duration: 900 });
  }, [targetBlend, reduced, blend]);

  const backgroundStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      blend.value,
      [0, 1],
      [colors.lightBlue, colors.peach],
      'RGB',
    ),
  }));

  const boosting = telemetry.overrideUntil !== null && telemetry.overrideUntil > now;
  const stale = connection !== 'online' || now - telemetry.ts > 90_000;
  const displaySetTemp = toDisplayTemp(telemetry.setTemp, settings.unit);
  // Live mode: only readings that really came from the puck are shown, never sample values.
  const { noLiveReading, offerDemo } = homeReadingState(settings.mockMode, telemetry, connection);
  const readingAt = formatClock(new Date(telemetry.ts).getHours() * 60 + new Date(telemetry.ts).getMinutes());
  const minDisplay = toDisplayTemp(18, settings.unit);
  const maxDisplay = toDisplayTemp(30, settings.unit);

  return (
    <Animated.View style={[styles.root, backgroundStyle]}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Link href="/rooms" asChild>
            <Pressable hitSlop={8} accessibilityLabel={`${t('home.room')}: ${device.room}`}>
              <T variant="caption" tone="muted">
                {t('home.room')}
              </T>
              <T variant="section">{device.room}</T>
            </Pressable>
          </Link>
          <View style={styles.puckState}>
            <View
              style={[
                styles.dot,
                { backgroundColor: settings.mockMode ? colors.ink40 : connection === 'online' ? colors.blue : colors.peachDeep },
              ]}
            />
            <T variant="caption" tone="muted">
              {settings.mockMode
                ? t('home.demoBadge')
                : connection === 'online'
                  ? `${t('home.liveBadge')} · ${t('home.puckOnline')}`
                  : t('home.puckOffline')}
            </T>
          </View>
        </View>

        {/* scrolls when the text does not fit above the controls (small phones, large text) */}
        <ScrollView
          style={styles.heroScroll}
          contentContainerStyle={styles.hero}
          showsVerticalScrollIndicator={false}>
          {noLiveReading ? (
            <View style={styles.noReading} accessibilityRole="text">
              <T variant="title" style={styles.centerText}>
                {t('home.noReading')}
              </T>
              <T variant="body" tone="muted" style={styles.centerText}>
                {t('home.noReadingHint')}
              </T>
            </View>
          ) : (
            <TemperatureHero
              tempC={telemetry.temp}
              displayTemp={toDisplayTemp(telemetry.temp, settings.unit)}
              unit={settings.unit}
              humidity={telemetry.humidity}
              status={statusLine(telemetry, now, language, settings.unit)}
              updatedLabel={stale ? `${formatAgo(telemetry.ts, now, language)} · ${readingAt}` : undefined}
            />
          )}
          <Link href="/plan" asChild>
            <Pressable accessibilityLabel={t('home.seeTodaysPlan')} hitSlop={12}>
              <T variant="caption" tone="blue" style={styles.planLink}>
                {t('home.seeTodaysPlan')}
              </T>
            </Pressable>
          </Link>
          {settings.mockMode ? (
            <T variant="caption" tone="muted" style={styles.demoNote}>
              {t('home.demoNote')}
            </T>
          ) : null}
          {settings.mockMode && !config.useMock ? (
            <Pressable
              onPress={() => updateSettings({ mockMode: false })}
              accessibilityRole="button"
              accessibilityLabel={t('home.backToPuck')}
              hitSlop={8}
              style={styles.linkButton}>
              <T variant="caption" tone="blue">
                {t('home.backToPuck')}
              </T>
            </Pressable>
          ) : null}
          {telemetry.demo && typeof telemetry.minute === 'number' ? (
            <T variant="caption" tone="peach" style={styles.gridHelpNote}>
              {t('home.demoTime', { time: formatClock(telemetry.minute) })}
            </T>
          ) : null}
          {activeGridHelp ? (
            <T variant="caption" tone="muted" style={styles.gridHelpNote}>
              Helping the grid until {activeGridHelp.untilLabel}
            </T>
          ) : null}
        </ScrollView>

        <View style={[styles.surface, { paddingBottom: tabBarSpace }]}>
          {connection === 'offline' && !settings.mockMode ? (
            <T variant="caption" tone="muted" style={styles.offlineNote}>
              {t('home.offlineNote')}
              {connectionError ? ` (${connectionError})` : ''}
            </T>
          ) : null}
          {offerDemo ? (
            <Pressable
              onPress={() => updateSettings({ mockMode: true })}
              accessibilityRole="button"
              accessibilityLabel={`${t('home.tryDemo')}, ${t('home.demoTag')}`}
              style={({ pressed }) => [styles.demoButton, pressed && styles.pressed]}>
              <T variant="button">{t('home.tryDemo')}</T>
              <View style={styles.demoTag}>
                <T variant="caption" tone="muted" style={styles.demoTagText}>
                  {t('home.demoTag').toUpperCase()}
                </T>
              </View>
            </Pressable>
          ) : null}
          <PowerToggle on={telemetry.acOn} onChange={setPower} />
          <TemperatureStepper
            value={displaySetTemp}
            unit={settings.unit}
            min={minDisplay}
            max={maxDisplay}
            onChange={(value) => setSetTemp(fromDisplayTemp(value, settings.unit))}
          />
          <FanSelector value={telemetry.fan} />
          <ComfortButton
            active={boosting}
            remainingLabel={
              telemetry.overrideUntil
                ? t('home.heldUntil', {
                    time: formatClock(new Date(telemetry.overrideUntil).getHours() * 60 + new Date(telemetry.overrideUntil).getMinutes()),
                  })
                : ''
            }
            onPress={boostComfort}
          />
        </View>
      </SafeAreaView>
      <GridRequestSheet
        event={pendingGridEvent}
        onAccept={(id) => respondToGrid(id, true)}
        onDecline={(id) => respondToGrid(id, false)}
      />
    </Animated.View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: { flex: 1, flexShrink: 1, minHeight: 0,
    // backgroundColor is animated above; this is just the pre-paint fallback.
    backgroundColor: colors.lightBlue,
  },
  safe: { flex: 1, flexShrink: 1, minHeight: 0 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.sm,
  },
  puckState: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingTop: spacing.xs },
  dot: { width: 7, height: 7, borderRadius: 4 },
  heroScroll: { flex: 1, minHeight: 0 },
  hero: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: spacing.md },
  planLink: { marginTop: spacing.lg },
  gridHelpNote: { marginTop: spacing.xs },
  demoNote: { marginTop: spacing.xs, textAlign: 'center', paddingHorizontal: spacing.screen },
  surface: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: radii.section,
    borderTopRightRadius: radii.section,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.lg,
    // Keeps the comfort button above the floating tab bar.
    paddingBottom: spacing.tabBarClearance,
    gap: spacing.sm,
  },
  offlineNote: { marginBottom: spacing.xs },
  noReading: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.screen },
  centerText: { textAlign: 'center' },
  linkButton: { minHeight: 44, justifyContent: 'center', marginTop: spacing.xxs },
  demoButton: {
    minHeight: 52,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.ink20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    marginBottom: spacing.xs,
  },
  demoTag: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.ink40,
    borderRadius: radii.chip,
    paddingHorizontal: spacing.xs,
    paddingVertical: 1,
  },
  demoTagText: { letterSpacing: 0.8 },
  pressed: { opacity: 0.75 },
});
