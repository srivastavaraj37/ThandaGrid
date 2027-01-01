import { useState } from 'react';
import { router, type Href } from 'expo-router';
import { AirVent, Baby, EllipsisVertical, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { fontFamily, radii, spacing, typeScale, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { toDisplayTemp } from '@/lib/format';
import { LOCAL_BRAND, type AcInfo } from '@/lib/ownSavings';
import type { Device } from '@/lib/types';
import { INITIAL_TELEMETRY } from '@/data/mock';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { AcForm } from '@/components/setup/AcForm';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { BackButton } from '@/components/ui/BackButton';
import { ListGroup, ListRow } from '@/components/ui/List';
import { T } from '@/components/ui/T';
import { Toggle } from '@/components/ui/Toggle';

export default function RoomsScreen() {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const {
    device: activeDevice,
    devices,
    telemetryByDevice,
    settings,
    selectDevice,
    renameDevice,
    removeDevice,
    telemetry,
    setCare,
    setRoomAc,
  } = useApp();
  const { t } = useTranslation();

  const [optionsFor, setOptionsFor] = useState<Device | null>(null);
  const [acFor, setAcFor] = useState<{ room: Device; ac: AcInfo } | null>(null);
  const [renameTarget, setRenameTarget] = useState<Device | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Device | null>(null);

  const unitLabel = settings.unit === 'fahrenheit' ? '°F' : '°C';

  return (
    <Screen tabBar={false}>
      <BackButton />

      <View style={styles.titleBlock}>
        <T variant="title">{t('rooms.title')}</T>
        <T variant="body" tone="muted">
          {t('rooms.subtitle')}
        </T>
      </View>

      <ScrollView
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}>
        {devices.map((item) => {
          const roomTelemetry = telemetryByDevice[item.id] ?? INITIAL_TELEMETRY;
          const displayTemp = toDisplayTemp(roomTelemetry.temp, settings.unit);
          const isActive = item.id === activeDevice.id;

          return (
            <RoomRow
              key={item.id}
              item={item}
              tempLabel={`${displayTemp}${unitLabel}`}
              isActive={isActive}
              careLabel={(isActive ? telemetry.care : roomTelemetry.care) ? t('rooms.careOn') : undefined}
              onlineLabel={item.online ? t('common.online') : t('common.offline')}
              activeLabel={t('common.active')}
              optionsLabel={t('rooms.options', { room: item.room })}
              onSelect={() => {
                haptic.tap();
                selectDevice(item.id);
                router.navigate('/');
              }}
              onOptions={() => setOptionsFor(item)}
            />
          );
        })}
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label={t('rooms.addRoom')}
          variant="blue"
          fullWidth
          icon={<Plus size={20} strokeWidth={1.75} color={colors.onBlue} />}
          onPress={() => {
            haptic.tap();
            router.push('/setup/choose' as Href); // keep this Wi-Fi or change it: asked first
          }}
        />
      </View>

      {/* What can be done with a room */}
      <BottomSheet visible={optionsFor !== null} title={optionsFor?.room ?? ''} closeLabel={t('common.close')} onClose={() => setOptionsFor(null)}>
        <ListGroup>
          {/* each room has its own; the puck (1.7.0+) changes it only for the room it is in now */}
          {telemetry.day ? (
            <ListRow
              Icon={Baby}
              title={t('rooms.careTitle')}
              note={t(optionsFor?.id === activeDevice.id ? 'rooms.careLine' : 'rooms.careOther')}
              right={
                optionsFor?.id === activeDevice.id ? (
                  <Toggle
                    value={!!telemetry.care}
                    accessibilityLabel={t('rooms.careTitle')}
                    onValueChange={(on) => {
                      haptic.tap();
                      setCare(on);
                    }}
                  />
                ) : undefined
              }
            />
          ) : null}
          <ListRow
            Icon={AirVent}
            title={t('ac.row')}
            note={optionsFor?.ac?.brand ? undefined : t('ac.rowNote')}
            value={optionsFor?.ac?.brand === LOCAL_BRAND ? t('ac.local') : optionsFor?.ac?.brand}
            onPress={() => {
              if (optionsFor) setAcFor({ room: optionsFor, ac: optionsFor.ac ?? {} });
              setOptionsFor(null);
            }}
          />
          <ListRow
            Icon={Pencil}
            title={t('rooms.rename')}
            onPress={() => {
              setRenameTarget(optionsFor);
              setOptionsFor(null);
            }}
          />
          <ListRow
            Icon={Trash2}
            title={t('rooms.remove')}
            titleTone="peach"
            onPress={() => {
              setRemoveTarget(optionsFor);
              setOptionsFor(null);
            }}
          />
        </ListGroup>
      </BottomSheet>

      {/* Which AC is in the room, for their own saving */}
      <BottomSheet visible={acFor !== null} title={acFor?.room.room ?? ''} closeLabel={t('common.close')} onClose={() => setAcFor(null)}>
        {acFor ? (
          <>
            <AcForm value={acFor.ac} onChange={(ac) => setAcFor({ ...acFor, ac })} />
            <Button
              label={t('ac.save')}
              fullWidth
              onPress={() => {
                haptic.confirm();
                setRoomAc(acFor.room.id, acFor.ac);
                setAcFor(null);
              }}
            />
          </>
        ) : null}
      </BottomSheet>

      {/* Rename room sheet */}
      <BottomSheet
        visible={renameTarget !== null}
        title={t('rooms.renameTitle')}
        closeLabel={t('common.close')}
        onClose={() => setRenameTarget(null)}>
        {renameTarget ? (
          <RenameSheetContent
            key={renameTarget.id}
            initialName={renameTarget.room}
            placeholder={t('rooms.roomNamePlaceholder')}
            saveLabel={t('common.save')}
            cancelLabel={t('common.cancel')}
            onSave={(nextName) => {
              haptic.confirm();
              renameDevice(renameTarget.id, nextName);
              setRenameTarget(null);
            }}
            onCancel={() => setRenameTarget(null)}
          />
        ) : null}
      </BottomSheet>

      {/* Remove confirmation sheet */}
      <BottomSheet
        visible={removeTarget !== null}
        title={
          removeTarget ? t('rooms.removeConfirmTitle', { name: removeTarget.room }) : ''
        }
        closeLabel={t('common.close')}
        onClose={() => setRemoveTarget(null)}>
        <T variant="body" tone="muted">
          {devices.length <= 1 ? t('rooms.cannotRemoveLast') : t('rooms.removeConfirmBody')}
        </T>
        <View style={styles.sheetActions}>
          {devices.length > 1 && removeTarget ? (
            <Button
              label={t('rooms.remove')}
              variant="peach"
              fullWidth
              onPress={() => {
                haptic.confirm();
                removeDevice(removeTarget.id);
                setRemoveTarget(null);
              }}
            />
          ) : null}
          <Button
            label={t('common.cancel')}
            variant="quiet"
            fullWidth
            onPress={() => setRemoveTarget(null)}
          />
        </View>
      </BottomSheet>
    </Screen>
  );
}

interface RoomRowProps {
  item: Device;
  tempLabel: string;
  isActive: boolean;
  /** shown only when a baby or an older person sleeps in this room */
  careLabel?: string;
  onlineLabel: string;
  activeLabel: string;
  optionsLabel: string;
  onSelect: () => void;
  onOptions: () => void;
}

function RoomRow({ item, tempLabel, isActive, careLabel, onlineLabel, activeLabel, optionsLabel, onSelect, onOptions }: RoomRowProps) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={[styles.row, isActive && styles.rowActive]}>
      <Pressable
        onPress={onSelect}
        accessibilityRole="button"
        accessibilityState={{ selected: isActive }}
        accessibilityLabel={[item.room, onlineLabel, tempLabel, careLabel].filter(Boolean).join(', ')}
        style={({ pressed }) => [styles.rowMain, pressed && styles.rowPressed]}>
        <View style={styles.rowLeft}>
          <T variant="section" numberOfLines={1}>
            {item.room}
          </T>
          <View style={styles.nameLine}>
            <View style={[styles.dot, { backgroundColor: item.online ? colors.lightBlueDeep : colors.peachDeep }]} />
            <T variant="caption" tone="muted">
              {isActive ? `${onlineLabel} · ${activeLabel}` : onlineLabel}
            </T>
          </View>
          {careLabel ? (
            <View style={styles.care}>
              <Baby size={14} strokeWidth={1.75} color={colors.blueDeep} />
              <T variant="caption" tone="blue">
                {careLabel}
              </T>
            </View>
          ) : null}
        </View>
        <T variant="title" style={styles.temp}>
          {tempLabel}
        </T>
      </Pressable>
      <Pressable onPress={onOptions} accessibilityRole="button" accessibilityLabel={optionsLabel} hitSlop={6} style={styles.more}>
        <EllipsisVertical size={20} strokeWidth={1.75} color={colors.ink60} />
      </Pressable>
    </View>
  );
}

interface RenameSheetContentProps {
  initialName: string;
  placeholder: string;
  saveLabel: string;
  cancelLabel: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}

function RenameSheetContent({
  initialName,
  placeholder,
  saveLabel,
  cancelLabel,
  onSave,
  onCancel,
}: RenameSheetContentProps) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const [name, setName] = useState(initialName);

  return (
    <View style={styles.renameBody}>
      <TextInput
        value={name}
        onChangeText={setName}
        placeholder={placeholder}
        placeholderTextColor={colors.ink40}
        autoFocus
        returnKeyType="done"
        onSubmitEditing={() => {
          if (name.trim()) onSave(name);
        }}
        style={styles.input}
      />
      <View style={styles.sheetActions}>
        <Button
          label={saveLabel}
          variant="blue"
          fullWidth
          onPress={() => {
            if (name.trim()) onSave(name);
          }}
        />
        <Button label={cancelLabel} variant="quiet" fullWidth onPress={onCancel} />
      </View>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  titleBlock: { marginTop: spacing.lg, gap: spacing.xxs },
  listScroll: { flex: 1, marginTop: spacing.lg },
  listContent: { gap: spacing.sm, paddingBottom: spacing.md },
  care: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 88,
    paddingLeft: spacing.md + 4,
    paddingRight: spacing.xxs,
    borderRadius: radii.section - 4,
    backgroundColor: colors.creamLight,
  },
  rowActive: { backgroundColor: colors.blueSoft },
  rowMain: { flex: 1, minHeight: 88, paddingVertical: spacing.sm + 2, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowPressed: { opacity: 0.6 },
  rowLeft: { flex: 1, gap: spacing.xxs },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  temp: { fontWeight: '300', fontSize: 30, lineHeight: 38 },
  more: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  footer: { paddingTop: spacing.md },
  renameBody: { gap: spacing.md },
  input: {
    fontFamily,
    fontSize: typeScale.body,
    color: colors.ink,
    backgroundColor: colors.cream,
    borderRadius: radii.control,
    paddingHorizontal: spacing.md,
    minHeight: 52,
    borderWidth: 1,
    borderColor: colors.ink20,
  },
  sheetActions: { gap: spacing.xs },
});
