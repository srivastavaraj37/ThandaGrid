import { helpSet, planBlocks } from '@/lib/dayPlan';
import { DEFAULT_CONFIG, peakSetFor } from '@/lib/tg-logic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { AlertTriangle, AudioLines, ChevronRight, Mic, Send, Volume2 } from 'lucide-react-native';
import { fontFamily, radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { useApp } from '@/state/AppProvider';
import { puckView } from '@/lib/liveState';
import { haptic } from '@/lib/haptics';
import { useTranslation, type TranslationKey } from '@/i18n';
import { LOCALES, translate } from '@/i18n/translate';
import { KeyboardAvoid, useKeyboardOpen } from '@/components/layout/KeyboardAvoid';
import { useTabBarSpace } from '@/lib/useTabBarSpace';
import { apiUrl } from '@/lib/config';
import { formatClock, toDisplayTemp } from '@/lib/format';
import { explainPuck } from '@/lib/puckExplain';
import { OWN_NIGHTS, ownSavings } from '@/lib/ownSavings';
import { puckOf, roomOf } from '@/lib/rooms';
import { demoSavings } from '@/lib/savingsModel';
import { keptHours } from '@/services/savings';
import { useNow } from '@/lib/useNow';
import { useMic } from '@/lib/useMic';
import { TalkAudio } from '@/lib/talkAudio';
import { useLiveTalk } from '@/lib/useLiveTalk';
import { useTalk } from '@/lib/useTalk';
import { languageOf } from '@/lib/voiceTurn';
import { transcribeRecording } from '@/services/transcribe';
import { playVoice, stopVoice } from '@/services/voice';
import { DictationBar } from '@/components/saathi/DictationBar';
import { LiveWave } from '@/components/saathi/LiveWave';
import { TalkPanel } from '@/components/saathi/TalkPanel';
import { PressableScale } from '@/components/ui/PressableScale';
import { T } from '@/components/ui/T';
import { readAction, type SaathiAction } from '@/lib/saathiAction';
import { timerRows, timersAt, timersOf, timerTimes, withTimers, type AcTimer } from '@/lib/timers';

/** The mic stays open while Saathi speaks where the phone can do that; a browser takes turns. */
const useConversation = TalkAudio ? useLiveTalk : useTalk;

interface Msg {
  role: 'user' | 'saathi';
  text: string;
  /** a Hinglish or Tanglish answer in its own letters: the voice reads those properly */
  say?: string;
  error?: boolean;
  unverified?: boolean;
  /** an action Saathi suggests: nothing happens until the family taps Yes */
  action?: SaathiAction;
  actionState?: 'ask' | 'done' | 'no' | 'notSent' | 'full';
}

/** Same comfort rules the puck runs, in words, for the facts list. */
const MODE_WORDS: Record<string, string> = {
  OFF: 'AC off',
  NORMAL: 'the daily plan',
  PRE_COOL: 'pre-cool before the evening peak',
  PEAK: "evening peak, 7 to 11 PM: a little warmer, as far as this family has shown it is fine with, never above 27 °C unless they like it warmer",
  EVENT: "helping the grid: up to 3 °C above the family's own temperature, never above 27 °C, until about midnight",
  COMFORT_GUARD: 'comfort guard: the room was too warm, so the AC went down',
  USER_HOLD: "following the family's own choice for 2 hours",
  COOL_FAST: "cooling fast because the family chose 16 to 20 °C; when the room reaches their own temperature the AC goes back to it by itself",
};

const LANG_CODE = { english: 'en', hindi: 'hi', tamil: 'ta' } as const;

/** Room the server keeps for the facts (web/app/api/saathi/route.ts). */
const FACTS_MAX = 2500;
/** Longest question the server reads. */
const QUESTION_MAX = 300;
const DICTATION_MAX_MS = 45_000;

/** The chat so far, so Saathi can follow up. Newest first choice, but the very first question is always kept. */
function chatSoFar(msgs: Msg[], room: number): string {
  const head = '\nEARLIER IN THIS CHAT (only to follow the conversation; readings in it may be old, use the facts above):';
  const line = (m: Msg) => `${m.role === 'user' ? 'Family' : 'Saathi'}: ${m.text.replace(/\s+/g, ' ').slice(0, 220)}`;
  const usable = msgs.filter((m) => !m.error);
  if (usable.length === 0) return '';
  const first = `First question: ${line(usable[0])}`;
  let left = room - head.length - first.length - 2;
  if (left < 0) return '';
  const recent: string[] = [];
  for (const m of usable.slice(1).reverse()) {
    const l = line(m);
    if (l.length + 1 > left) break;
    left -= l.length + 1;
    recent.unshift(l);
  }
  return [head, first, ...recent].join('\n');
}

const clockOf = (ms: number) => formatClock(new Date(ms).getHours() * 60 + new Date(ms).getMinutes());

/** Each timer in words; an on and the off after it are one line. names: both, on, off */
function timerLines(list: AcTimer[], [both, on, off]: [TranslationKey, TranslationKey, TranslationKey], say: ReturnType<typeof useTranslation>['t']): string[] {
  return timerRows(list).map((r) =>
    r.on !== undefined && r.off !== undefined
      ? say(both, { from: clockOf(r.on), to: clockOf(r.off) })
      : r.on !== undefined
        ? say(on, { time: clockOf(r.on) })
        : say(off, { time: clockOf(r.off as number) }),
  );
}

export default function SaathiScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const tabBarSpace = useTabBarSpace();
  // with the keyboard open the tab bar is hidden under it, so the message box can sit right on the keyboard
  const keyboardOpen = useKeyboardOpen();
  const { t, language } = useTranslation();
  const {
    telemetry,
    device,
    settings,
    plan,
    activeGridHelp,
    totalCredits,
    connection,
    onlineSince,
    puckStartingUntil,
    setSetTemp,
    feelFeedback,
    setPower,
    backToPlan,
    addTimers,
    cancelTimer,
  } = useApp();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [off, setOff] = useState(false);
  const mic = useMic();
  const [dictation, setDictation] = useState<'off' | 'listening' | 'writing'>('off');
  const [micNote, setMicNote] = useState<string | null>(null);
  const dictationRun = useRef(0);
  const scrollRef = useRef<ScrollViewInstance>(null);
  const locale = LOCALES[language];
  const talkStyle = settings.talkStyle ?? 'mix';
  const now = useNow();

  const facts = useMemo(() => {
    const unit = settings.unit === 'fahrenheit' ? 'F' : 'C';
    const hours = settings.mockMode ? null : keptHours(puckOf(device), roomOf(device));
    const own = settings.mockMode ? demoSavings() : ownSavings(hours ?? [], now, device.ac);
    const rs = (s: { rs: number; units: number }) => `about Rs ${Math.round(s.rs)} (${s.units.toFixed(1)} units)`;
    const source = settings.mockMode ? 'SIMULATED demo puck (no real device connected)' : 'LIVE from the real ThandaPuck';
    const lines = [`Time now: ${clockOf(now)}`, `Room: ${device.room}`, `Readings below are ${source}.`];
    const noReading = !settings.mockMode && !telemetry.live;
    const view = puckView(settings.mockMode, telemetry, connection, now, onlineSince, puckStartingUntil);
    if (noReading) {
      lines[2] = 'No reading has come from the puck yet. The room temperature, humidity and AC state are unknown: say so and never guess them.';
    } else if (view === 'saved') {
      lines[2] = 'Readings below are from the real ThandaPuck, saved about once a minute. The AC cannot be changed from this website copy: the family changes it in the app on their phone.';
    } else if (!settings.mockMode && view !== 'live') {
      lines[2] = `The puck is not sending now. The readings below are OLD, from ${clockOf(telemetry.ts)}. Say they are old; never call them current.`;
    }
    const readings = [
      `Room temperature: ${toDisplayTemp(telemetry.temp, settings.unit)} °${unit}${telemetry.sensor === 'DHT11' ? ' (DHT11 sensor, accurate to about 2 degrees)' : ''}`,
      `Humidity: ${Math.round(telemetry.humidity)}%`,
      `AC: ${telemetry.acOn ? `on, set to ${toDisplayTemp(telemetry.setTemp, settings.unit)} °${unit}${telemetry.pendingSet === undefined ? '' : ` (family chose ${toDisplayTemp(telemetry.pendingSet, settings.unit)} °${unit}, the AC gets it within 5 minutes)`}` : 'off'}`,
      telemetry.puckMode ? `Comfort rule now: ${MODE_WORDS[telemetry.puckMode] ?? telemetry.puckMode}` : '',
      telemetry.overrideUntil && telemetry.overrideUntil > now
        ? `Family's own choice kept until ${clockOf(telemetry.overrideUntil)}`
        : '',
    ];
    const wish = telemetry.wish ?? DEFAULT_CONFIG.startSet;
    const peakRise = toDisplayTemp(peakSetFor(wish), settings.unit) - toDisplayTemp(wish, settings.unit);
    if (!noReading) lines.push(...readings);
    // the puck keeps the timers also while its sensor is silent
    lines.push(
      timersOf(telemetry, now).length > 0
        ? `Timers set by the family: ${timersOf(telemetry, now).map((x) => `AC ${x.on ? 'on' : 'off'} at ${clockOf(x.at)}`).join(', ')}`
        : 'No timer is set.',
    );
    // said outright, so an answer never mixes up the room with the AC's setting, or the morning with the evening peak
    const minute = new Date(now).getHours() * 60 + new Date(now).getMinutes();
    const peak = minute >= plan.peakStart && minute < plan.peakEnd;
    lines.push(peak ? 'It IS the evening peak now.' : 'It is NOT the evening peak now: never give the peak as the reason for something now.');
    if (!noReading && telemetry.acOn) {
      const own = telemetry.overrideUntil && telemetry.overrideUntil > now;
      lines.push(
        `The room is at ${toDisplayTemp(telemetry.temp, settings.unit)}, the AC is set to ${toDisplayTemp(telemetry.setTemp, settings.unit)}: two different things.${own ? ` Why the AC is at ${toDisplayTemp(telemetry.setTemp, settings.unit)}: the family chose it themselves.` : ''}`,
      );
      if (!own) {
        // the same reason and next step as the card on Home, so the two never disagree
        const said = explainPuck(telemetry, now, (c) => `${toDisplayTemp(c, settings.unit)} °${unit}`);
        lines.push(`Why the AC is at ${toDisplayTemp(telemetry.setTemp, settings.unit)} now: ${translate('english', said.why.key, said.why.params)} ${translate('english', said.next.key, said.next.params)}`);
      }
    }
    // firmware 1.7.0+: the puck's own plan, the same as on the plan page
    const dayText = (day: number[]) =>
      `The puck's plan if nobody changes the AC: ${planBlocks(day).map((b) => `${formatClock(b.start)} to ${formatClock(b.end)} ${toDisplayTemp(b.setC, settings.unit)} °${unit}`).join(', ')}. It is never above ${toDisplayTemp(Math.max(wish, telemetry.care ? 26 : 27), settings.unit)} °${unit}${telemetry.care ? ', because a baby or an older person sleeps here' : ''}, and it learns from what the family does.`;
    lines.push(
      `The family's own temperature: ${toDisplayTemp(wish, settings.unit)} °${unit} (${telemetry.learnN ? `learned from ${telemetry.learnN} of their choices` : 'the start for a new home, nothing learned yet'}). ${telemetry.day && !telemetry.test ? dayText(telemetry.day) : `Evening peak ${formatClock(plan.peakStart)} to ${formatClock(plan.peakEnd)}: ${toDisplayTemp(peakSetFor(wish), settings.unit)} °${unit} (${peakRise === 0 ? 'the same as their own' : `${peakRise} °${unit} above their own`}); back to their own at ${formatClock(23 * 60 + (telemetry.slot ?? 0))}.`} While helping the grid: ${toDisplayTemp(helpSet(wish, telemetry.day, telemetry.care), settings.unit)} °${unit}. The puck does not control the ceiling fan; a fan on low is only a tip.`,
      `DISCOM grid help now: ${activeGridHelp ? `yes, until ${activeGridHelp.untilLabel}` : 'no'}. Grid credits earned so far: ${totalCredits}`,
      `Savings, an ESTIMATE${settings.mockMode ? ' from a SIMULATED demo home' : ' from what this AC did, against the family\'s own usual setting'}: ${
        settings.mockMode || hours ? `${rs(own.day)} in the last 24 hours, ${rs(own.week)} in the last 7 days, ` : 'the last days are on the Savings page, '
      }${rs(own.summer)} expected for the whole summer, April to September${own.nights >= OWN_NIGHTS ? '' : ' (that of a typical home with such an AC, because few nights are counted yet)'}.`,
      'There is no power meter yet, so exact savings for this home are not known.',
    );
    return lines.filter(Boolean).join('\n');
  }, [telemetry, device, settings, plan, activeGridHelp, totalCredits, connection, onlineSince, puckStartingUntil, now]);

  useEffect(() => {
    // the first page starts at its top; only a chat follows its newest line
    if (msgs.length > 0) scrollRef.current?.scrollToEnd({ animated: true });
  }, [msgs, busy]);

  const quietScroll = useRef<() => void>(() => undefined);
  useEffect(() => {
    quietScroll.current = () => {
      if (msgs.length > 0) scrollRef.current?.scrollToEnd({ animated: false });
    };
  });

  /** Asks Saathi and writes both sides into the chat. Gives the answer back for the voice; null if there is none. */
  const ask = async (question: string, spoken = false): Promise<Msg | null> => {
    const q = question.trim();
    if (!q || (busy && !spoken)) return null;
    setMicNote(null);
    if (!spoken) setInput('');
    setMsgs((m) => [...m, { role: 'user', text: q }]);
    setBusy(true);
    try {
      const url = apiUrl('/api/saathi');
      if (!url) {
        setMsgs((m) => [...m, { role: 'saathi', text: t('saathi.offline'), error: true }]);
        return null;
      }
      const body = JSON.stringify({
        question: q,
        lang: LANG_CODE[language],
        facts: facts + chatSoFar(msgs, FACTS_MAX - facts.length),
        actions: true,
        timers: telemetry.timers !== undefined,
        spoken,
        style: talkStyle,
      });
      const post = () => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
      // a dropped connection or a server hiccup is tried once more before the family sees an error
      let res: Response;
      try {
        res = await post();
        if (res.status >= 500 && res.status !== 503) throw new Error(String(res.status));
      } catch {
        await new Promise((r) => setTimeout(r, 1000));
        res = await post();
      }
      const data = await res.json().catch(() => ({}));
      if (res.status === 503 && data.error === 'not-configured') {
        setOff(true);
        setMsgs((m) => [...m, { role: 'saathi', text: t('saathi.notReady'), error: true }]);
      } else if (!res.ok || !data.answer) {
        setMsgs((m) => [...m, { role: 'saathi', text: t('saathi.error'), error: true }]);
      } else {
        let action = readAction(data.action) ?? undefined;
        if (action?.kind === 'cancel_timer' && action.times) {
          // the card names the timers as they are now; none at that time = nothing to cancel, so no card
          const was = timersAt(timersOf(telemetry, now), action.times);
          action = was.length > 0 ? { ...action, was } : undefined;
        }
        const reply: Msg = {
          role: 'saathi',
          text: String(data.answer),
          say: typeof data.say === 'string' ? data.say : undefined,
          unverified: (data.unverified?.length ?? 0) > 0,
          action,
          actionState: action ? 'ask' : undefined,
        };
        setMsgs((m) => [...m, reply]);
        return reply;
      }
    } catch {
      setMsgs((m) => [...m, { role: 'saathi', text: t('saathi.error'), error: true }]);
    } finally {
      setBusy(false);
    }
    return null;
  };

  const talk = useConversation(mic, locale, talkStyle, async (question) => {
    const reply = await ask(question, true);
    return reply ? { text: reply.say ?? reply.text, written: reply.text, needsTap: reply.action !== undefined } : null;
  });
  const talking = talk.phase !== 'off';
  // the talk is closed and the chat is back: its newest line is in view
  useEffect(() => {
    if (talking) return;
    const timer = setTimeout(() => quietScroll.current(), 50);
    return () => clearTimeout(timer);
  }, [talking]);
  // the big circle and the round key beside the message box both start the same talk
  const startTalk = () => {
    Keyboard.dismiss();
    setMicNote(null);
    talk.begin();
  };

  // The mic: what was said goes into the message box, to read (or fix) before sending
  const startDictation = async () => {
    stopVoice();
    setMicNote(null);
    setDictation('listening');
    const started = await mic.start((_level, ms) => {
      if (ms >= DICTATION_MAX_MS) void finishDictation();
    });
    if (started === 'ok' || started === 'cancelled') return;
    setDictation('off');
    setMicNote(started === 'denied' ? t('saathi.micDenied') : t('saathi.micError'));
  };
  const cancelDictation = () => {
    dictationRun.current++;
    setDictation('off');
    void mic.cancel();
  };
  const finishDictation = async () => {
    const id = ++dictationRun.current;
    setDictation('writing');
    try {
      const uri = await mic.stop();
      const text = uri ? await transcribeRecording(uri, talkStyle) : '';
      if (id !== dictationRun.current) return;
      if (text) setInput((before) => `${before.trim()} ${text}`.trim().slice(0, QUESTION_MAX));
      else setMicNote(t('saathi.talkQuiet'));
    } catch (e) {
      console.warn(`[saathi] mic: ${(e as Error).message}`);
      if (id === dictationRun.current) setMicNote(t('saathi.textError'));
    } finally {
      if (id === dictationRun.current) setDictation('off');
    }
  };

  // Leaving Saathi or the app always switches the mic and the voice off
  const quietRef = useRef<() => void>(() => undefined);
  useEffect(() => {
    quietRef.current = () => {
      if (talking) talk.end();
      else if (dictation !== 'off') cancelDictation();
      stopVoice();
    };
  });
  useFocusEffect(useCallback(() => () => quietRef.current(), []));
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' && !mic.asking.current) quietRef.current();
    });
    return () => sub.remove();
  }, [mic]);

  // The family said Yes: the same commands as the Home screen buttons, nothing else
  const answerAction = (index: number, yes: boolean) => {
    const m = msgs[index];
    if (!m?.action || m.actionState !== 'ask') return;
    let state: Msg['actionState'] = 'no';
    if (yes) {
      if (!settings.mockMode && connection !== 'online') {
        state = 'notSent';
      } else {
        const a = m.action;
        if (a.kind === 'set_temp') setSetTemp(a.setC);
        else if (a.kind === 'feel') feelFeedback(a.dir);
        else if (a.kind === 'ac') setPower(a.on);
        else if (a.kind === 'plan') backToPlan();
        else if (a.kind === 'cancel_timer') cancelTimer(a.times && timersAt(timersOf(telemetry, now), a.times).map((x) => x.at));
        state = 'done';
        if (a.kind === 'timer' || a.kind === 'timers') {
          const times = timerTimes(a.kind === 'timer' ? [a] : a.list);
          if (telemetry.timers && !withTimers(timersOf(telemetry, now), times)) state = 'full';
          else addTimers(times);
        }
      }
    }
    setMsgs((all) => all.map((x, i) => (i === index ? { ...x, actionState: state } : x)));
    // the card was what the conversation waited for: go on listening
    if (talk.note === 'answer') talk.answered();
  };

  /** The card speaks the language of Saathi's answer, so "tap हाँ" and the button say the same */
  const cardText = (answer: string): typeof t => (key, params) => translate(languageOf(answer, language), key, params);
  const actionText = (a: SaathiAction, say: typeof t) => {
    const unit = settings.unit === 'fahrenheit' ? '°F' : '°C';
    switch (a.kind) {
      case 'set_temp':
        return say('saathi.actSetTemp', { temp: `${toDisplayTemp(a.setC, settings.unit)} ${unit}` });
      case 'feel':
        return a.dir === 1 ? say('saathi.actFeelCold') : say('saathi.actFeelWarm');
      case 'ac':
        return a.on ? say('saathi.actAcOn') : say('saathi.actAcOff');
      case 'plan':
        return say('saathi.actPlan');
      case 'timer':
      case 'timers':
        return timerLines(timerTimes(a.kind === 'timer' ? [a] : a.list), ['saathi.actTimerBoth', 'saathi.actTimerOn', 'saathi.actTimerOff'], say).join('\n');
      default:
        if (!a.times) return say(telemetry.timers && telemetry.timers.length > 1 ? 'saathi.actCancelAll' : 'saathi.actCancelTimer');
        return timerLines(a.was ?? [], ['home.timerBoth', 'home.timerOn', 'home.timerOff'], say)
          .map((timer) => say('saathi.actCancelOne', { timer }))
          .join('\n');
    }
  };

  const speak = (text: string) => playVoice(text, locale);

  /** What the family has to see of an answer, in the chat and during a talk: the Yes or No for the AC, and a warning */
  const needsEyes = (m: Msg, i: number) => (
    <>
      {m.action ? (
        <View style={styles.actionCard}>
          <T variant="body">{actionText(m.action, cardText(m.text))}</T>
          {m.actionState === 'ask' ? (
            <View style={styles.actionRow}>
              <Pressable
                onPress={() => answerAction(i, true)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.actionYes, pressed && styles.pressed]}>
                <T variant="body" style={styles.userText}>
                  {cardText(m.text)('saathi.actYes')}
                </T>
              </Pressable>
              <Pressable
                onPress={() => answerAction(i, false)}
                accessibilityRole="button"
                style={({ pressed }) => [styles.actionNo, pressed && styles.pressed]}>
                <T variant="body" tone="blue">
                  {cardText(m.text)('saathi.actNo')}
                </T>
              </Pressable>
            </View>
          ) : (
            <T variant="caption" tone={m.actionState === 'done' ? 'blue' : 'muted'}>
              {m.actionState === 'done'
                ? cardText(m.text)('saathi.actDone')
                : m.actionState === 'full'
                  ? cardText(m.text)('saathi.actTimersFull')
                : m.actionState === 'notSent'
                  ? cardText(m.text)('saathi.actNotSent')
                  : cardText(m.text)('saathi.actSkipped')}
            </T>
          )}
        </View>
      ) : null}
      {m.unverified ? (
        <View style={styles.warnRow}>
          <AlertTriangle size={14} strokeWidth={1.75} color={colors.peachDeep} />
          <T variant="caption" tone="peach" style={styles.warnText}>
            {t('saathi.unverified')}
          </T>
        </View>
      ) : null}
    </>
  );
  const last = msgs.length - 1;
  const latest = msgs[last];

  const suggestions = [t('saathi.q1'), t('saathi.q2'), t('saathi.q3')];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <KeyboardAvoid style={styles.flex}>
        <View style={styles.header}>
          <T variant="title">{t('saathi.title')}</T>
          <T variant="caption" tone="muted">
            {t('saathi.subtitle')}
          </T>
        </View>

        <ScrollView
          ref={scrollRef}
          style={styles.flex}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          {/* during a talk only the big circle is shown; the chat is kept and is back when the talk is closed */}
          {(talking ? [] : msgs).map((m, i) =>
            m.role === 'user' ? (
              <View key={i} style={[styles.bubble, styles.userBubble]}>
                <T variant="body" style={styles.userText}>
                  {m.text}
                </T>
              </View>
            ) : (
              <View key={i} style={styles.saathiWrap}>
                <View style={[styles.bubble, styles.saathiBubble, m.error && styles.errorBubble]}>
                  <T variant="body" tone={m.error ? 'muted' : 'ink'}>
                    {m.text}
                  </T>
                </View>
                {needsEyes(m, i)}
                {!m.error ? (
                  <Pressable
                    onPress={() => speak(m.say ?? m.text)}
                    accessibilityRole="button"
                    accessibilityLabel={t('saathi.listen')}
                    style={({ pressed }) => [styles.listenBtn, pressed && styles.pressed]}>
                    <Volume2 size={16} strokeWidth={1.75} color={colors.blueDeep} />
                    <T variant="caption" tone="blue">
                      {t('saathi.listen')}
                    </T>
                  </Pressable>
                ) : null}
              </View>
            ),
          )}
          {busy && !talking ? (
            <View style={[styles.bubble, styles.saathiBubble, styles.thinking]}>
              <ActivityIndicator size="small" color={colors.blue} />
              <T variant="caption" tone="muted">
                {t('saathi.thinking')}
              </T>
            </View>
          ) : null}

          {talking || (msgs.length === 0 && !off) ? (
            <View style={styles.suggestions}>
              <View style={styles.hello}>
                <PressableScale
                  onPress={() => {
                    haptic.tap();
                    if (talking) talk.tap();
                    else startTalk();
                  }}
                  disabled={(busy && !talking) || dictation !== 'off' || talk.phase === 'writing' || talk.phase === 'thinking'}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={t(talking ? 'saathi.speak' : 'saathi.startTalk')}>
                  <View style={[styles.orb, talking && styles.orbTalking]}>
                    {talk.phase === 'paused' ? (
                      <Mic size={44} strokeWidth={1.5} color={colors.blueDeep} />
                    ) : (
                      <LiveWave phase={talk.phase} levels={mic.levels} color={colors.blueDeep} size={talking ? 52 : 36} />
                    )}
                  </View>
                </PressableScale>
                {talking && latest?.role === 'saathi' ? (
                  latest.error ? (
                    <T variant="caption" tone="muted" style={styles.helloText}>
                      {latest.text}
                    </T>
                  ) : latest.action || latest.unverified ? (
                    <View style={styles.talkCard}>{needsEyes(latest, last)}</View>
                  ) : null
                ) : null}
                {talking ? null : (
                  <>
                    <T variant="button" tone="blue">
                      {t('saathi.tapToTalk')}
                    </T>
                    <T variant="caption" tone="muted" style={styles.helloText}>
                      {t('saathi.grounded')}
                    </T>
                  </>
                )}
              </View>
              {talking ? null : (
                <>
                  <View style={styles.suggestionList}>
                    {suggestions.map((s) => (
                      <Pressable
                        key={s}
                        onPress={() => void ask(s)}
                        accessibilityRole="button"
                        style={({ pressed }) => [styles.suggestion, pressed && styles.pressed]}>
                        <T variant="body" style={styles.flex}>
                          {s}
                        </T>
                        <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} />
                      </Pressable>
                    ))}
                  </View>
                  <T variant="caption" tone="faint">
                    {t('saathi.voicePrivacy')}
                  </T>
                </>
              )}
            </View>
          ) : null}
        </ScrollView>

        {micNote ? (
          <T variant="caption" tone="peach" style={styles.micNote} accessibilityLiveRegion="polite">
            {micNote}
          </T>
        ) : null}
        {talking ? (
          <TalkPanel
            phase={talk.phase}
            note={talk.note}
            onEnd={talk.end}
            bottomSpace={tabBarSpace}
          />
        ) : (
          <View style={[styles.composer, { paddingBottom: keyboardOpen ? spacing.sm : tabBarSpace }]}>
            {dictation !== 'off' ? (
              <DictationBar
                writing={dictation === 'writing'}
                levels={mic.levels}
                onCancel={cancelDictation}
                onDone={() => void finishDictation()}
              />
            ) : (
              <>
                <View style={styles.inputWrap}>
                  <TextInput
                    value={input}
                    onChangeText={setInput}
                    placeholder={t('saathi.placeholder')}
                    placeholderTextColor={colors.ink40}
                    multiline
                    maxLength={QUESTION_MAX}
                    style={styles.input}
                    returnKeyType="send"
                    submitBehavior="blurAndSubmit"
                    onSubmitEditing={() => void ask(input)}
                    accessibilityLabel={t('saathi.placeholder')}
                  />
                  <Pressable
                    onPress={() => void startDictation()}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={t('saathi.speak')}
                    style={({ pressed }) => [styles.micBtn, busy && styles.sendBtnDisabled, pressed && styles.pressed]}>
                    <Mic size={22} strokeWidth={1.75} color={colors.blueDeep} />
                  </Pressable>
                </View>
                {input.trim() ? (
                  <Pressable
                    onPress={() => void ask(input)}
                    accessibilityRole="button"
                    accessibilityLabel={t('saathi.send')}
                    disabled={busy}
                    style={({ pressed }) => [styles.sendBtn, busy && styles.sendBtnDisabled, pressed && styles.pressed]}>
                    <Send size={20} strokeWidth={1.75} color={colors.onBlue} />
                  </Pressable>
                ) : (
                  <Pressable
                    onPress={startTalk}
                    accessibilityRole="button"
                    accessibilityLabel={t('saathi.startTalk')}
                    disabled={busy || off}
                    style={({ pressed }) => [
                      styles.sendBtn,
                      (busy || off) && styles.sendBtnDisabled,
                      pressed && styles.pressed,
                    ]}>
                    <AudioLines size={22} strokeWidth={1.75} color={colors.onBlue} />
                  </Pressable>
                )}
              </>
            )}
          </View>
        )}
      </KeyboardAvoid>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.cream },
  flex: { flex: 1 },
  header: { paddingHorizontal: spacing.screen, paddingTop: spacing.lg, paddingBottom: spacing.xs, gap: 2 },
  hello: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, paddingVertical: spacing.md },
  helloText: { textAlign: 'center', maxWidth: 260 },
  talkCard: { alignSelf: 'stretch', gap: spacing.xs },
  orbTalking: { width: 168, height: 168, borderRadius: 84 },
  orb: {
    width: 112,
    height: 112,
    borderRadius: 56,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.creamLight,
    boxShadow: `0px 14px 36px ${colors.shadow}`,
  },
  messages: {
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
    gap: spacing.sm,
    flexGrow: 1,
  },
  bubble: {
    maxWidth: '88%',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
    borderRadius: 20,
  },
  userBubble: {
    alignSelf: 'flex-end',
    backgroundColor: colors.blue,
    borderBottomRightRadius: 6,
  },
  userText: { color: colors.onBlue },
  saathiWrap: { alignSelf: 'flex-start', maxWidth: '92%', gap: spacing.xxs },
  saathiBubble: {
    alignSelf: 'flex-start',
    backgroundColor: colors.creamLight,
    borderBottomLeftRadius: 6,
  },
  errorBubble: { backgroundColor: colors.peachSoft },
  warnRow: { flexDirection: 'row', gap: spacing.xxs, alignItems: 'flex-start', paddingLeft: spacing.xs },
  warnText: { flex: 1 },
  listenBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xxs,
    alignSelf: 'flex-start',
    minHeight: 44,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: colors.blueSoft,
  },
  thinking: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  actionCard: {
    gap: spacing.sm,
    padding: spacing.md,
    borderRadius: radii.control,
    backgroundColor: colors.blueSoft,
  },
  actionRow: { flexDirection: 'row', gap: spacing.sm },
  actionYes: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionNo: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.creamLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  suggestions: { flexGrow: 1, gap: spacing.sm },
  suggestionList: { gap: spacing.xs },
  suggestion: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 52,
    backgroundColor: colors.creamLight,
    borderRadius: radii.control + 4,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  pressed: { opacity: 0.75 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.sm,
    paddingBottom: spacing.tabBarClearance,
    backgroundColor: colors.cream,
  },
  inputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-end',
    backgroundColor: colors.creamLight,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: colors.ink08,
  },
  input: {
    flex: 1,
    minHeight: 46,
    maxHeight: 120,
    paddingLeft: spacing.md,
    paddingRight: spacing.xxs,
    paddingVertical: spacing.sm,
    color: colors.ink,
    fontFamily,
    fontSize: 16,
  },
  micBtn: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center' },
  micNote: { textAlign: 'center', paddingHorizontal: spacing.screen, paddingVertical: spacing.xs },
  sendBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnDisabled: { opacity: 0.45 },
});
