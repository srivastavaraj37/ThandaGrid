import { useRef, useState } from 'react';
import { router, type Href } from 'expo-router';
import { ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { fontFamily, radii, spacing, typeScale, type Palette, useThemedStyles, useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { toDisplayTemp } from '@/lib/format';
import type { Device } from '@/lib/types';
import { INITIAL_TELEMETRY } from '@/data/mock';
import { useApp } from '@/state/AppProvider';
import { useTranslation } from '@/i18n';
import { Screen } from '@/components/layout/Screen';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';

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
  } = useApp();
  const { t } = useTranslation();

  const [renameTarget, setRenameTarget] = useState<Device | null>(null);
  const [removeTarget, setRemoveTarget] = useState<Device | null>(null);

  const unitLabel = settings.unit === 'fahrenheit' ? '°F' : '°C';

  return (
    <Screen tabBar={false}>
      <Pressable
        onPress={() => router.back()}
        accessibilityLabel={t('common.back')}
        hitSlop={12}
        style={styles.back}>
        <ChevronLeft size={22} strokeWidth={1.75} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {t('common.back')}
        </T>
      </Pressable>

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
              onlineLabel={item.online ? t('common.online') : t('common.offline')}
              activeLabel={t('common.active')}
              renameLabel={t('rooms.rename')}
              removeLabel={t('rooms.remove')}
              onSelect={() => {
                haptic.tap();
                selectDevice(item.id);
                router.navigate('/');
              }}
              onRename={() => setRenameTarget(item)}
              onRemove={() => setRemoveTarget(item)}
            />
          );
        })}
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label={t('rooms.addRoom')}
          variant="blue"
          fullWidth
          icon={<Plus size={20} strokeWidth={1.75} color={colors.creamLight} />}
          onPress={() => {
            haptic.tap();
            router.push('/setup/choose' as Href); // keep this Wi-Fi or change it: asked first
          }}
        />
      </View>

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
  onlineLabel: string;
  activeLabel: string;
  renameLabel: string;
  removeLabel: string;
  onSelect: () => void;
  onRename: () => void;
  onRemove: () => void;
}

function RoomRow({
  item,
  tempLabel,
  isActive,
  onlineLabel,
  activeLabel,
  renameLabel,
  removeLabel,
  onSelect,
  onRename,
  onRemove,
}: RoomRowProps) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const swipeRef = useRef<SwipeableMethods>(null);

  const renderRightActions = () => (
    <View style={styles.actions}>
      <Pressable
        onPress={() => {
          haptic.tap();
          swipeRef.current?.close();
          onRename();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${renameLabel} ${item.room}`}
        style={[styles.actionBtn, styles.renameBtn]}>
        <Pencil size={18} strokeWidth={1.5} color={colors.blueDeep} />
        <T variant="caption" tone="blue">
          {renameLabel}
        </T>
      </Pressable>
      <Pressable
        onPress={() => {
          haptic.tap();
          swipeRef.current?.close();
          onRemove();
        }}
        accessibilityRole="button"
        accessibilityLabel={`${removeLabel} ${item.room}`}
        style={[styles.actionBtn, styles.removeBtn]}>
        <Trash2 size={18} strokeWidth={1.5} color={colors.peachDeep} />
        <T variant="caption" tone="peach">
          {removeLabel}
        </T>
      </Pressable>
    </View>
  );

  return (
    <View style={styles.rowWrap}>
      <ReanimatedSwipeable
        ref={swipeRef}
        renderRightActions={renderRightActions}
        overshootRight={false}
        rightThreshold={40}>
        <Pressable
          onPress={onSelect}
          accessibilityRole="button"
          accessibilityLabel={`${item.room}, ${onlineLabel}, ${tempLabel}`}
          style={({ pressed }) => [
            styles.row,
            isActive && styles.rowActive,
            pressed && styles.rowPressed,
          ]}>
          <View style={styles.rowLeft}>
            <View style={styles.nameLine}>
              <View
                style={[
                  styles.dot,
                  { backgroundColor: item.online ? colors.blue : colors.peachDeep },
                ]}
              />
              <T variant="section">{item.room}</T>
            </View>
            <T variant="caption" tone="muted" style={styles.statusSub}>
              {isActive ? `${onlineLabel} · ${activeLabel}` : onlineLabel}
            </T>
          </View>
          <T variant="title" style={styles.temp}>
            {tempLabel}
          </T>
        </Pressable>
      </ReanimatedSwipeable>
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
  back: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    minHeight: 44,
  },
  titleBlock: { marginTop: spacing.md, gap: spacing.xxs },
  listScroll: { flex: 1, marginTop: spacing.lg },
  listContent: { gap: spacing.xs, paddingBottom: spacing.md },
  rowWrap: {
    borderRadius: radii.control,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.creamLight,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 72,
    borderRadius: radii.control,
  },
  rowActive: {
    backgroundColor: colors.blueSoft,
  },
  rowPressed: { opacity: 0.75 },
  rowLeft: { flex: 1, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  statusSub: { marginLeft: spacing.sm + 8 },
  temp: { color: colors.ink, marginLeft: spacing.md },
  actions: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.xxs,
    paddingLeft: spacing.xs,
  },
  actionBtn: {
    width: 76,
    borderRadius: radii.control,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xxs,
    paddingHorizontal: spacing.xs,
  },
  renameBtn: { backgroundColor: colors.blueSoft },
  removeBtn: { backgroundColor: colors.peachSoft },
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
