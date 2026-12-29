import { PuckNowCard } from '@/components/home/PuckNowCard';
import { useEffect } from 'react';
import { Link, router } from 'expo-router';
import { Wifi, WifiOff } from 'lucide-react-native';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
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
import { puckView } from '@/lib/liveState';
import { useTranslation } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { gridHelpTiming } from '@/lib/gridWindow';
import {
  formatAgo,
  formatClock,
  fromDisplayTemp,
  statusLine,
  toDisplayTemp,
  warmth,
} from '@/lib/format';
import { T } from '@/components/ui/T';
import { Button } from '@/components/ui/Button';
import { TemperatureHero } from '@/components/home/TemperatureHero';
import { PowerToggle } from '@/components/home/PowerToggle';
import { TemperatureStepper } from '@/components/home/TemperatureStepper';
import { helpSetFor } from '@/lib/tg-logic';
import { AcFanRow } from '@/components/home/AcFanRow';
import { FanTip } from '@/components/home/FanTip';
import { FeelRow } from '@/components/home/FeelRow';
import { TimerRow } from '@/components/home/TimerRow';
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
    puckLink,
    onlineSince,
    irHeard,
    missedAt,
    puckStartingUntil,
    retryConnection,
    settings,
    flags,
    pendingGridEvent,
    activeGridHelp,
    setPower,
    setSetTemp,
    boostComfort,
    feelFeedback,
    cancelTimer,
    respondToGrid,
    updateSettings,
  } = useApp();
  const { t, language } = useTranslation();
  const now = useNow(5_000);
  const gridTiming = activeGridHelp ? gridHelpTiming(now, activeGridHelp.endsAt, telemetry.slot) : null;
  const reduced = useReducedMotion();
  const view = puckView(settings.mockMode, telemetry, connection, now, onlineSince, puckStartingUntil);
  // The last real reading never disappears: when the puck is away it stays, clearly marked as the last one.
  const hasLast = !settings.mockMode && device.id !== 'none' && !!telemetry.live && !!telemetry.receivedAt;
  const saved = view === 'saved'; // online, seen through the cloud copy: readings yes, commands no
  // the website copy shows the request too, and says that only the family's phone can answer for the home
  const webCopy = Platform.OS === 'web' && !settings.mockMode;
  const stale = hasLast && view !== 'live' && !saved;
  // back in the app: the newest reading is on its way, and a tap is already taken and delivered
  const updating = stale && view === 'connecting' && connection === 'online';
  const locked = saved || (stale && !updating);
  const showReading = view === 'live' || view === 'demo' || hasLast;
  const targetBlend = showReading ? warmth(telemetry.temp) : 0;
  const blend = useSharedValue(targetBlend);

  // The signature: one gentle blend between cool blue and warm peach.
  useEffect(() => {
    blend.value = reduced ? targetBlend : withTiming(targetBlend, { duration: 900 });
  }, [targetBlend, reduced, blend]);

  const backgroundStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(
      blend.value,
      [0, 1],
      [colors.heroCool, colors.heroWarm],
      'RGB',
    ),
  }));

  const boosting = telemetry.overrideUntil !== null && telemetry.overrideUntil > now;
  const displaySetTemp = toDisplayTemp(telemetry.pendingSet ?? telemetry.setTemp, settings.unit);
  const seen = telemetry.live && telemetry.receivedAt ? new Date(telemetry.receivedAt) : null;
  const openSetup = () => router.push(flags.setupDone && device.id !== 'none' ? '/setup/bluetooth?mode=wifi' : '/setup');
  const leaveDemo = () => updateSettings({ mockMode: false });
  const minDisplay = toDisplayTemp(16, settings.unit);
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
                { backgroundColor: settings.mockMode ? colors.ink40 : view === 'live' || saved ? colors.blue : colors.peachDeep },
              ]}
            />
            <T variant="caption" tone="muted">
              {settings.mockMode
                ? t('home.demoBadge')
                : view === 'live'
                  ? `${t('home.liveBadge')} · ${t(puckLink ? `home.link_${puckLink}` : 'home.puckOnline')}`
                  : saved
                    ? t('home.puckOnline')
                    : t(view === 'connecting' ? (stale ? 'home.reconnectingBadge' : 'home.connectingBadge') : view === 'waiting' ? 'home.waitingBadge' : 'home.puckOffline')}
            </T>
          </View>
        </View>

        {/* one scroll for the reading and the controls, so nothing is ever cut off (small phones, large text) */}
        <ScrollView
          style={styles.heroScroll}
          contentContainerStyle={styles.page}
          showsVerticalScrollIndicator={false}>
          <View style={styles.hero}>
          {view === 'demo' && !config.useMock ? (
            <View style={styles.demoBanner} accessibilityRole="alert">
              <T variant="button" style={styles.demoBannerText}>
                {t('home.demoBanner')}
              </T>
              <T variant="caption" style={styles.demoBannerText}>
                {t('home.demoBannerBody')}
              </T>
              <Pressable
                onPress={leaveDemo}
                accessibilityRole="button"
                accessibilityLabel={t('home.backToPuck')}
                hitSlop={8}
                style={styles.linkButton}>
                <T variant="button" tone="blue">
                  {t('home.backToPuck')}
                </T>
              </Pressable>
            </View>
          ) : null}
          {showReading ? (
            <TemperatureHero
              tempC={telemetry.temp}
              displayTemp={toDisplayTemp(telemetry.temp, settings.unit)}
              unit={settings.unit}
              humidity={telemetry.humidity}
              status={
                stale && seen
                  ? t(view === 'connecting' ? 'home.staleConnecting' : view === 'waiting' ? 'home.staleWaiting' : 'home.staleOffline', {
                      time: formatClock(seen.getHours() * 60 + seen.getMinutes()),
                    })
                  : statusLine(telemetry, now, language, settings.unit)
              }
              updatedLabel={(view === 'live' || saved || stale) && telemetry.receivedAt ? formatAgo(telemetry.receivedAt, now, language) : undefined}
            />
          ) : (
            <View style={styles.noReading} accessibilityLiveRegion="polite">
              <View style={styles.stateIcon}>
                {view === 'offline' ? (
                  <WifiOff size={30} strokeWidth={1.5} color={colors.ink} />
                ) : (
                  <Wifi size={30} strokeWidth={1.5} color={colors.ink} />
                )}
              </View>
              <T variant="title" style={styles.centerText}>
                {t(view === 'offline' ? 'home.offlineTitle' : view === 'connecting' ? 'home.connectingTitle' : 'home.noReading')}
              </T>
              <T variant="body" tone="muted" style={styles.centerText}>
                {t(view === 'offline' ? 'home.offlineNote' : view === 'connecting' ? 'home.connectingBody' : 'home.waitingBody')}
              </T>
              {seen && view !== 'connecting' ? (
                <T variant="caption" tone="muted" style={styles.centerText}>
                  {t('home.lastSeen', { time: formatClock(seen.getHours() * 60 + seen.getMinutes()) })}
                </T>
              ) : null}
            </View>
          )}
          {!settings.mockMode && irHeard && now - irHeard.at < 20_000 ? (
            <T variant="caption" tone={irHeard.known ? 'blue' : 'peach'} style={styles.gridHelpNote} accessibilityLiveRegion="polite">
              {irHeard.known ? t('home.remoteHeard', { brand: irHeard.proto }) : t('home.remoteHeardUnknown')}
            </T>
          ) : null}
          {missedAt && now - missedAt < 10_000 ? (
            <T variant="caption" tone="peach" style={styles.gridHelpNote} accessibilityLiveRegion="assertive">
              {t('home.notReceived')}
            </T>
          ) : null}
          {stale && view === 'offline' ? (
            <Pressable onPress={retryConnection} accessibilityRole="button" accessibilityLabel={t('setup.retry')} hitSlop={8} style={styles.linkButton}>
              <T variant="button" tone="blue">
                {t('setup.retry')}
              </T>
            </Pressable>
          ) : null}
          {view === 'live' ? <PuckNowCard now={now} /> : null}
          <Link href="/plan" asChild>
            <Pressable accessibilityLabel={t('home.seeTodaysPlan')} hitSlop={12}>
              <T variant="caption" tone="blue" style={styles.planLink}>
                {t('home.seeTodaysPlan')}
              </T>
            </Pressable>
          </Link>
          {settings.mockMode && config.useMock ? (
            <T variant="caption" tone="muted" style={styles.demoNote}>
              {t('home.demoNote')}
            </T>
          ) : null}
          {telemetry.demo && typeof telemetry.minute === 'number' ? (
            <T variant="caption" tone="peach" style={styles.gridHelpNote}>
              {t('home.demoTime', { time: formatClock(telemetry.minute) })}
            </T>
          ) : null}
          {/* the puck's own status line already says it is helping and until when: never two different times.
              Outside the evening window the request waits: say when it starts, or that this one never reaches it. */}
          {activeGridHelp && telemetry.puckMode !== 'EVENT' ? (
            <T variant="caption" tone="muted" style={styles.gridHelpNote}>
              {gridTiming?.kind === 'later'
                ? t('home.gridHelpLater', { time: formatClock(new Date(gridTiming.at).getHours() * 60 + new Date(gridTiming.at).getMinutes()), temp: toDisplayTemp(helpSetFor(telemetry.wish ?? 24), settings.unit), unit: settings.unit === 'fahrenheit' ? '°F' : '°C' })
                : gridTiming?.kind === 'never'
                  ? t('home.gridHelpNever', { time: activeGridHelp.untilLabel })
                  : t('home.gridHelpUntil', { until: activeGridHelp.untilLabel })}
            </T>
          ) : null}
          </View>

        <View style={[styles.surface, { paddingBottom: tabBarSpace }]}>
          {showReading ? (
            <>
          {locked ? (
            <T variant="caption" tone="muted" style={styles.staleNote}>
              {t(saved ? 'home.savedControls' : view === 'waiting' ? 'home.waitingControls' : 'home.staleControls')}
            </T>
          ) : null}
          <View pointerEvents={locked ? 'none' : 'auto'} style={locked ? styles.controlsOff : styles.controls} accessibilityElementsHidden={locked}>
          <PowerToggle on={telemetry.acOn} onChange={setPower} />
          <TemperatureStepper
            value={displaySetTemp}
            unit={settings.unit}
            min={minDisplay}
            max={maxDisplay}
            onChange={(value) => setSetTemp(fromDisplayTemp(value, settings.unit))}
          />
          <AcFanRow telemetry={telemetry} />
          <FeelRow telemetry={telemetry} unit={settings.unit} onFeedback={feelFeedback} />
          <FanTip />
          <TimerRow telemetry={telemetry} onCancel={cancelTimer} />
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
            </>
          ) : (
            <View style={styles.actions}>
              {device.id === 'none' ? (
                <Button label={t('home.setUpPuck')} fullWidth onPress={openSetup} />
              ) : view === 'connecting' ? null : (
                <>
                  {/* Try again reconnects; it never sends the family back into setup */}
                  <Button label={t('setup.retry')} fullWidth onPress={retryConnection} />
                  <Button label={t('settings.changeWifi')} variant="quiet" fullWidth onPress={openSetup} />
                </>
              )}
              <Button
                label={t('home.tryDemo')}
                variant="quiet"
                fullWidth
                onPress={() => updateSettings({ mockMode: true })}
              />
            </View>
          )}
        </View>
        </ScrollView>
      </SafeAreaView>
      <GridRequestSheet
        event={pendingGridEvent}
        note={webCopy ? t('gridAsk.webCopy') : undefined}
        onAccept={(id) => respondToGrid(id, true)}
        onDecline={(id) => respondToGrid(id, false)}
      />
    </Animated.View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: { flex: 1, flexShrink: 1, minHeight: 0,
    // backgroundColor is animated above; this is just the pre-paint fallback.
    backgroundColor: colors.heroCool,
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
  stateIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink08,
  },
  demoBanner: {
    alignSelf: 'stretch',
    marginHorizontal: spacing.screen,
    marginBottom: spacing.md,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.ink,
    backgroundColor: colors.creamLight,
  },
  demoBannerText: { textAlign: 'center' },
  actions: { gap: spacing.sm, paddingTop: spacing.xs },
  controls: { gap: spacing.xs },
  controlsOff: { gap: spacing.xs, opacity: 0.4 },
  staleNote: { textAlign: 'center', paddingBottom: spacing.xs },
  heroScroll: { flex: 1, minHeight: 0 },
  page: { flexGrow: 1 },
  hero: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingVertical: spacing.xs },
  planLink: { marginTop: spacing.sm },
  gridHelpNote: { marginTop: spacing.xs, textAlign: 'center', paddingHorizontal: spacing.screen },
  demoNote: { marginTop: spacing.xs, textAlign: 'center', paddingHorizontal: spacing.screen },
  surface: {
    backgroundColor: colors.cream,
    borderTopLeftRadius: radii.section,
    borderTopRightRadius: radii.section,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.md,
    // Keeps the comfort button above the floating tab bar.
    paddingBottom: spacing.tabBarClearance,
    gap: spacing.xs,
  },
  offlineNote: { marginBottom: spacing.xs },
  noReading: { alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.screen },
  centerText: { textAlign: 'center' },
  linkButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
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
