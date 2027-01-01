import { CalendarDays, ChevronDown, ChevronRight, Clock, Cloud, Fan, Wifi, WifiOff } from 'lucide-react-native';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AcFanChoice, fanName } from '@/components/home/AcFanChoice';
import { RoomDrawer } from '@/components/home/RoomDrawer';
import { Dial } from '@/components/home/Dial';
import { GridRequestSheet } from '@/components/home/GridRequestSheet';
import { NowSheet } from '@/components/home/NowSheet';
import { FeelKey, PowerKey, RemoteKey, StepKey } from '@/components/home/RemoteKeys';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { config } from '@/lib/config';
import { helpSet } from '@/lib/dayPlan';
import { formatAgo, formatClock, fromDisplayTemp, statusLine, toDisplayTemp, warmth } from '@/lib/format';
import { gridHelpTiming } from '@/lib/gridWindow';
import { haptic } from '@/lib/haptics';
import { puckView } from '@/lib/liveState';
import { DEMO_HREF } from '@/lib/routes';
import { timersOf } from '@/lib/timers';
import { useNow } from '@/lib/useNow';
import { useTabBarSpace } from '@/lib/useTabBarSpace';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';

/** Everything except the dial, and the smallest dial a finger can still turn. Below that the page may scroll. */
const AROUND_DIAL = 284;
const SMALLEST_DIAL = 176;
const LARGEST_DIAL = 316;
/** The ring is open at the bottom: the power key moves up into that gap, and still stays clear of the circle. */
const INTO_GAP = 18;
const SHOWS_HUMIDITY = 240;

const clockOf = (at: Date) => formatClock(at.getHours() * 60 + at.getMinutes());

/** The remote: one dial, one power key and a few keys, all on one page. Everything else is one tap away. */
export default function HomeScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const tabBarSpace = useTabBarSpace();
  const { width } = useWindowDimensions();
  const {
    device,
    telemetry,
    connection,
    onlineSince,
    irHeard,
    missedAt,
    puckStartingUntil,
    puckLink,
    retryConnection,
    settings,
    flags,
    pendingGridEvent,
    activeGridHelp,
    setPower,
    setSetTemp,
    feelFeedback,
    backToPlan,
    respondToGrid,
    updateSettings,
  } = useApp();
  const { t, language } = useTranslation();
  const now = useNow(5_000);
  const reduced = useReducedMotion();
  const [sheet, setSheet] = useState<'now' | 'fan' | 'rooms' | null>(null);
  const [askedAt, setAskedAt] = useState(0);
  const [height, setHeight] = useState(0);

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
  const demoHome = view === 'demo' && !config.useMock;

  // The signature: the page is a little green in a cool room and a little coral in a warm one.
  const targetBlend = showReading ? warmth(telemetry.temp) : 0;
  const blend = useSharedValue(targetBlend);
  useEffect(() => {
    blend.value = reduced ? targetBlend : withTiming(targetBlend, { duration: 900 });
  }, [targetBlend, reduced, blend]);
  const backgroundStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(blend.value, [0, 1], [colors.heroCool, colors.heroWarm], 'RGB'),
  }));

  const fahrenheit = settings.unit === 'fahrenheit';
  const unit = fahrenheit ? '°F' : '°C';
  const setTo = toDisplayTemp(telemetry.pendingSet ?? telemetry.setTemp, settings.unit);
  const roomNow = toDisplayTemp(telemetry.temp, settings.unit);
  const lowest = toDisplayTemp(16, settings.unit);
  const highest = toDisplayTemp(30, settings.unit);
  const change = (value: number) => setSetTemp(fromDisplayTemp(Math.min(highest, Math.max(lowest, value)), settings.unit));
  const seen = telemetry.live && telemetry.receivedAt ? new Date(telemetry.receivedAt) : null;
  const openSetup = () => router.push(flags.setupDone && device.id !== 'none' ? '/setup/bluetooth?mode=wifi' : '/setup');

  // the AC is off the plan because of the family (a 2-hour choice, "cool fast", or a "Too cold" / "Too warm" tap not
  // learned yet): they may go back to the plan now. After 15 s without an answer the key works again.
  const holding =
    view === 'live' && telemetry.acOn && (telemetry.puckMode === 'USER_HOLD' || telemetry.puckMode === 'COOL_FAST' || !!telemetry.nudge);
  const asking = holding && now - askedAt < 15_000;
  const goBackToPlan = useCallback(() => {
    haptic.tap();
    setAskedAt(Date.now());
    backToPlan();
  }, [backToPlan]);

  // --- what the family should know now, the most important first: Home shows the first, the sheet shows them all ---
  const notes: { text: string; warm?: boolean }[] = [];
  if (missedAt && now - missedAt < 10_000) notes.push({ text: t('home.notReceived'), warm: true });
  if (view === 'live' && telemetry.held) notes.push({ text: t('puckNow.held'), warm: true });
  if (stale && seen)
    notes.push({
      text: t(view === 'connecting' ? 'home.staleConnecting' : view === 'waiting' ? 'home.staleWaiting' : 'home.staleOffline', { time: clockOf(seen) }),
      warm: view !== 'connecting',
    });
  if (locked) notes.push({ text: t(saved ? 'home.savedControls' : view === 'waiting' ? 'home.waitingControls' : 'home.staleControls') });
  const testing = view === 'live' && !!telemetry.test;
  if (testing) notes.push({ text: t('puckNow.testRunning', { time: formatClock(telemetry.minute ?? 0) }), warm: true });
  if (!settings.mockMode && irHeard && now - irHeard.at < 20_000)
    notes.push({
      // the puck calls a taught remote "your remote": the sentence already says that, so only a brand is added
      text: irHeard.known && irHeard.proto !== 'your remote' ? t('home.remoteHeard', { brand: irHeard.proto }) : t('home.remoteHeardUnknown'), warm: !irHeard.known });
  // the puck's own status line already says it is helping and until when: never two different times.
  // Outside the evening window the request waits: say when it starts, or that this one never reaches it.
  if (activeGridHelp && telemetry.puckMode !== 'EVENT') {
    const timing = gridHelpTiming(now, activeGridHelp.endsAt, telemetry.slot);
    notes.push({
      text:
        timing?.kind === 'later'
          ? t('home.gridHelpLater', {
              time: clockOf(new Date(timing.at)),
              temp: toDisplayTemp(helpSet(telemetry.wish ?? 24, telemetry.day, telemetry.care), settings.unit),
              unit,
            })
          : timing?.kind === 'never'
            ? t('home.gridHelpNever', { time: activeGridHelp.untilLabel })
            : t('home.gridHelpUntil', { until: activeGridHelp.untilLabel }),
    });
  }
  if (telemetry.demo && typeof telemetry.minute === 'number') notes.push({ text: t('home.demoTime', { time: formatClock(telemetry.minute) }), warm: true });
  const status = showReading && !stale ? statusLine(telemetry, now, language, settings.unit) : '';
  const first = notes[0] ?? { text: status };
  const more = notes.map((n) => n.text);
  // while live, the sheet's own "Now" line already says it
  if (status && view !== 'live' && view !== 'demo') more.push(status);
  if (settings.mockMode) more.push(t(config.useMock ? 'home.demoNote' : 'home.demoBannerBody'));
  const cardAction = stale && view === 'offline' ? { label: t('setup.retry'), run: retryConnection } : holding ? { label: asking ? '…' : t('home.plan'), run: goBackToPlan } : null;

  const lim = telemetry.lim ?? 0; // from the puck: already at the coldest (1) or at the warmest (2)
  const nextTimer = timersOf(telemetry, now)[0];
  const extra = demoHome ? 52 : 0;
  const dial = Math.round(Math.max(SMALLEST_DIAL, Math.min(LARGEST_DIAL, width - spacing.screen * 2, height - AROUND_DIAL - extra)));
  const tooSmall = height > 0 && height < SMALLEST_DIAL + AROUND_DIAL + extra;

  const stateText = settings.mockMode
    ? t('home.demoBadge')
    : view === 'live'
      ? t('home.liveBadge')
      : saved
        ? t('home.puckOnline')
        : t(view === 'connecting' ? (stale ? 'home.reconnectingBadge' : 'home.connectingBadge') : view === 'waiting' ? 'home.waitingBadge' : 'home.puckOffline');
  const stateColor = settings.mockMode ? colors.ink40 : view === 'live' || saved ? colors.lightBlueDeep : colors.peachDeep;
  // live: a small sign for how, straight over the same Wi-Fi (or hotspot) or through the cloud; the words are in Settings
  const LinkIcon = view !== 'live' || settings.mockMode || !puckLink ? null : puckLink === 'wifi' ? Wifi : Cloud;

  return (
    <Animated.View style={[styles.root, backgroundStyle]}>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.header}>
          <Pressable
            onPress={() => {
              haptic.tap();
              setSheet('rooms');
            }}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={`${t('home.room')}: ${device.room}`}
            style={styles.room}>
            <T variant="title" numberOfLines={1} maxFontSizeMultiplier={1.2} style={styles.roomName}>
              {device.room}
            </T>
            <ChevronDown size={20} strokeWidth={2} color={colors.ink40} />
          </Pressable>
          <View
            style={styles.state}
            accessible
            accessibilityLabel={LinkIcon && puckLink ? `${stateText}, ${t(`home.link_${puckLink}`)}` : stateText}>
            {LinkIcon ? <LinkIcon size={15} strokeWidth={2.25} color={stateColor} /> : <View style={[styles.dot, { backgroundColor: stateColor }]} />}
            <T variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.2}>
              {stateText}
            </T>
          </View>
        </View>

        {/* made to fit one screen; it scrolls only when a very small screen leaves no room for it */}
        <ScrollView
          style={styles.fill}
          contentContainerStyle={[styles.page, { paddingBottom: tabBarSpace }]}
          scrollEnabled={tooSmall || !showReading}
          bounces={false}
          overScrollMode="never"
          showsVerticalScrollIndicator={false}
          onLayout={(e) => setHeight(e.nativeEvent.layout.height - tabBarSpace)}>
          {demoHome ? (
            <View style={styles.demo} accessibilityRole="alert">
              <T variant="button" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.fill}>
                {t('home.demoBanner')}
              </T>
              <Pressable onPress={() => updateSettings({ mockMode: false })} accessibilityRole="button" hitSlop={12}>
                <T variant="button" tone="blue">
                  {t('home.backToPuck')}
                </T>
              </Pressable>
            </View>
          ) : null}

          {showReading ? (
            height > 0 ? (
              <>
                <View pointerEvents={locked ? 'none' : 'auto'} style={[styles.remote, locked && styles.locked]} accessibilityElementsHidden={locked}>
                  <Dial
                    size={dial}
                    value={setTo}
                    min={lowest}
                    max={highest}
                    on={telemetry.acOn}
                    disabled={locked}
                    onChange={change}
                    accessibilityLabel={`${t('home.temperature')}. ${t('home.tempA11y', {
                      temp: roomNow,
                      unit: t(fahrenheit ? 'home.fahrenheitWord' : 'home.celsiusWord'),
                      humidity: telemetry.humidity,
                      status: first.text,
                    })}`}>
                    <T variant="caption" tone="muted" maxFontSizeMultiplier={1.15} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.center, { maxWidth: dial * 0.68 }]}>
                      {/* a small circle has room for the temperature only; the screen reader always says both */}
                      {`${t('home.roomShort')} ${roomNow}°${dial < SHOWS_HUMIDITY ? '' : `  ·  ${t('home.humidity', { value: telemetry.humidity })}`}`}
                    </T>
                  </Dial>
                  <View style={styles.keysRow} pointerEvents="box-none">
                    <StepKey up={false} disabled={setTo <= lowest} next={setTo - 1} onPress={() => change(setTo - 1)} />
                    <PowerKey on={telemetry.acOn} onChange={setPower} />
                    <StepKey up disabled={setTo >= highest} next={setTo + 1} onPress={() => change(setTo + 1)} />
                  </View>
                </View>

                <View style={styles.note}>
                  <Pressable
                    onPress={() => {
                      haptic.tap();
                      if (testing) router.push(DEMO_HREF);
                      else setSheet('now');
                    }}
                    accessibilityRole="button"
                    accessibilityHint={t('home.details')}
                    accessibilityLiveRegion="polite"
                    style={styles.noteText}>
                    <T variant="caption" tone={first.warm ? 'peach' : 'muted'} numberOfLines={2} maxFontSizeMultiplier={1.15} style={styles.fill}>
                      {first.text}
                    </T>
                    {cardAction ? null : <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />}
                  </Pressable>
                  {cardAction ? (
                    <Pressable
                      onPress={cardAction.run}
                      disabled={asking}
                      accessibilityRole="button"
                      accessibilityLabel={holding ? t(asking ? 'puckNow.backToPlanAsked' : 'puckNow.backToPlan') : cardAction.label}
                      hitSlop={8}
                      style={styles.noteKey}>
                      <T variant="button" tone="blue" maxFontSizeMultiplier={1.15}>
                        {holding && !asking ? `↺ ${cardAction.label}` : cardAction.label}
                      </T>
                    </Pressable>
                  ) : null}
                </View>

                <View pointerEvents={locked ? 'none' : 'auto'} style={locked && styles.locked} accessibilityElementsHidden={locked}>
                  <FeelKey cold={telemetry.acOn && (lim & 2) === 0} warm={telemetry.acOn && (lim & 1) === 0} onPress={feelFeedback} />
                </View>

                <View style={styles.keys}>
                  {telemetry.fanCtl === undefined ? null : (
                    <RemoteKey
                      Icon={Fan}
                      label={t('home.acFan')}
                      value={telemetry.fanCtl === 0 ? '-' : t(fanName(telemetry))}
                      dimmed={locked || !telemetry.acOn || telemetry.fanCtl === 0}
                      onPress={() => setSheet('fan')}
                    />
                  )}
                  {nextTimer ? (
                    <RemoteKey Icon={Clock} label={t('home.timer')} value={clockOf(new Date(nextTimer.at))} active onPress={() => setSheet('now')} />
                  ) : (
                    <RemoteKey Icon={CalendarDays} label={t('home.plan')} value={t('home.today')} onPress={() => router.push('/plan')} />
                  )}
                </View>
              </>
            ) : null
          ) : (
            <>
              <View style={styles.away} accessibilityLiveRegion="polite">
                <View style={styles.awayDisc}>
                  {view === 'offline' ? (
                    <WifiOff size={40} strokeWidth={1.5} color={colors.ink60} />
                  ) : (
                    <Wifi size={40} strokeWidth={1.5} color={colors.blueDeep} />
                  )}
                </View>
                <T variant="title" style={styles.center}>
                  {t(view === 'offline' ? 'home.offlineTitle' : view === 'connecting' ? 'home.connectingTitle' : 'home.noReading')}
                </T>
                <T variant="body" tone="muted" style={styles.center}>
                  {t(view === 'offline' ? 'home.offlineNote' : view === 'connecting' ? 'home.connectingBody' : 'home.waitingBody')}
                </T>
                {seen && view !== 'connecting' ? (
                  <T variant="caption" tone="muted" style={styles.center}>
                    {t('home.lastSeen', { time: clockOf(seen) })}
                  </T>
                ) : null}
              </View>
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
                <Button label={t('home.tryDemo')} variant="quiet" fullWidth onPress={() => updateSettings({ mockMode: true })} />
              </View>
            </>
          )}
        </ScrollView>
      </SafeAreaView>

      <RoomDrawer visible={sheet === 'rooms'} onClose={() => setSheet(null)} />
      <NowSheet
        visible={sheet === 'now'}
        onClose={() => setSheet(null)}
        now={now}
        live={view === 'live' || view === 'demo'}
        notes={more}
        updated={(view === 'live' || saved || stale) && telemetry.receivedAt ? formatAgo(telemetry.receivedAt, now, language) : undefined}
        holding={holding}
        asking={asking}
        onBackToPlan={goBackToPlan}
      />
      <BottomSheet visible={sheet === 'fan'} onClose={() => setSheet(null)} title={t('home.acFan')} closeLabel={t('common.close')}>
        <View pointerEvents={locked ? 'none' : 'auto'} style={locked && styles.locked}>
          <AcFanChoice telemetry={telemetry} onLeave={() => setSheet(null)} />
        </View>
      </BottomSheet>
      <GridRequestSheet
        event={pendingGridEvent}
        note={webCopy ? t('gridAsk.webCopy') : undefined}
        onAccept={(id) => respondToGrid(id, true)}
        onDecline={(id) => respondToGrid(id, false)}
      />
    </Animated.View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    // the background is animated above; this is only the first paint
    root: { flex: 1, flexShrink: 1, minHeight: 0, backgroundColor: colors.heroCool },
    safe: { flex: 1, flexShrink: 1, minHeight: 0 },
    fill: { flex: 1 },
    center: { textAlign: 'center' },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      height: 56,
      paddingHorizontal: spacing.screen,
    },
    room: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, flexShrink: 1, minHeight: 44 },
    roomName: { flexShrink: 1, fontSize: 22, lineHeight: 30, fontWeight: '500' },
    state: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 32,
      maxWidth: '55%',
      paddingHorizontal: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: colors.creamLight,
    },
    dot: { width: 8, height: 8, borderRadius: 4 },
    page: { flexGrow: 1, justifyContent: 'space-between', paddingHorizontal: spacing.screen, paddingTop: spacing.xs },
    demo: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      height: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.control,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.ink40,
    },
    remote: { alignItems: 'center' },
    locked: { opacity: 0.45 },
    keysRow: {
      alignSelf: 'stretch',
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginTop: -INTO_GAP,
    },
    note: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, height: 44 },
    noteText: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    noteKey: {
      height: 40,
      justifyContent: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      backgroundColor: colors.blueSoft,
    },
    keys: { flexDirection: 'row', gap: spacing.sm },
    away: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.lg },
    awayDisc: {
      width: 148,
      height: 148,
      borderRadius: 74,
      marginBottom: spacing.lg,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.creamLight,
      boxShadow: `0px 14px 36px ${colors.shadow}`,
    },
    actions: { gap: spacing.sm },
  });
