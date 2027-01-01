import { Cpu } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { ListRow } from '@/components/ui/List';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';
import { haptic } from '@/lib/haptics';
import { puckOf } from '@/lib/rooms';
import { useNow } from '@/lib/useNow';
import { fetchOffer, newerVersion, type PuckOffer } from '@/services/puckUpdate';
import { useApp } from '@/state/AppProvider';

/** longer than a slow download, the restart and the way back online */
const GIVE_UP_MS = 6 * 60_000;

/** The puck's version, and one tap to a newer one: the puck downloads, checks and starts it itself (firmware 1.8.0+). */
export function PuckVersion() {
  const { t, language } = useTranslation();
  const { device, telemetry, connection, settings, updatePuck } = useApp();
  const puck = puckOf(device);
  const running = telemetry.firmware ?? device.firmwareVersion;
  const [offer, setOffer] = useState<{ puck: string; offer: PuckOffer } | null>(null);
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<{ v: string; at: number } | null>(null);
  const now = useNow(2_000);
  const can = !settings.mockMode && device.id !== 'none';

  const [check, setCheck] = useState<'asking' | 'noAnswer' | null>(null);
  const checkNow = async () => {
    setCheck('asking');
    const o = await fetchOffer(puck);
    if (o) setOffer({ puck, offer: o });
    setCheck(o ? null : 'noAnswer');
  };

  useEffect(() => {
    if (!can) return;
    let here = true;
    void fetchOffer(puck).then((o) => here && o && setOffer({ puck, offer: o }));
    return () => {
      here = false;
    };
  }, [can, puck]);

  const offered = can && telemetry.ota && offer?.puck === puck ? offer.offer : null;
  const next = offered?.v && newerVersion(offered.v, running) ? { v: offered.v, notes: offered.notes } : null;
  const started = !!asked && running !== asked.v && now - asked.at < GIVE_UP_MS;
  const loading = telemetry.upd !== undefined && connection === 'online';
  // the puck says why it stopped; the reason before the tap is old news
  const failed = !loading && (telemetry.updWhy ? !asked || now - asked.at > 4_000 : !!asked && running !== asked.v && !started);
  const busy = !failed && (loading || started);
  const lang = language === 'hindi' ? 'hi' : language === 'tamil' ? 'ta' : 'en';
  const note = busy
    ? loading
      ? t('puckUpdate.running', { p: telemetry.upd ?? 0 })
      : t('puckUpdate.restarting')
    : failed
      ? t(/soon|setup|taught|test/.test(telemetry.updWhy ?? '') ? 'puckUpdate.wait' : 'puckUpdate.failed')
      : next
        ? t('puckUpdate.ready', { v: next.v })
        : check
          ? t(check === 'asking' ? 'puckUpdate.checking' : 'puckUpdate.noAnswer')
          : !can
            ? undefined
            : offer?.puck === puck
              ? t(telemetry.ota ? 'puckUpdate.done' : 'puckUpdate.none')
              : t('puckUpdate.check');

  return (
    <>
      <ListRow
        Icon={Cpu}
        title={t('settings.firmware')}
        note={note}
        noteTone={failed ? 'peach' : 'muted'}
        value={running}
        onPress={!can || busy || check === 'asking' ? undefined : next ? (connection === 'online' ? () => setOpen(true) : undefined) : () => void checkNow()}
      />
      <BottomSheet visible={open} onClose={() => setOpen(false)} title={t('puckUpdate.title')} closeLabel={t('common.close')}>
        {next ? (
          <>
            <T variant="section">{t('puckUpdate.ready', { v: next.v })}</T>
            {next.notes[lang] ?? next.notes.en ? <T variant="body">{next.notes[lang] ?? next.notes.en}</T> : null}
            <T variant="body" tone="muted">
              {t('puckUpdate.body')}
            </T>
            <Button
              label={t('puckUpdate.start')}
              fullWidth
              onPress={() => {
                haptic.confirm();
                setAsked({ v: next.v, at: Date.now() });
                updatePuck(next.v);
                setOpen(false);
              }}
            />
          </>
        ) : null}
      </BottomSheet>
    </>
  );
}
