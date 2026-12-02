import { useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ScrollViewInstance,
} from 'react-native';
import { X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useReducedMotion } from 'react-native-reanimated';
import { radii, spacing, typeScale, type Palette, useThemedStyles, useColors } from '@/theme';
import { formatClock } from '@/lib/format';
import { haptic } from '@/lib/haptics';
import { useTranslation } from '@/i18n';
import { Button } from './Button';
import { SegmentedControl } from './SegmentedControl';
import { T } from './T';

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const MINUTES = Array.from({ length: 12 }, (_, index) => index * 5);
const CHIP_STEP = 52;

interface Props {
  visible: boolean;
  title: string;
  start: number;
  end?: number;
  onSave: (start: number, end?: number) => void;
  onClose: () => void;
}

/** A bottom sheet with two calm rows of time chips. */
export function TimePickerSheet({ visible, ...props }: Props) {
  const reduced = useReducedMotion();

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduced ? 'none' : 'slide'}
      onRequestClose={props.onClose}>
      {visible ? (
        <SheetContent
          key={`${props.start}-${props.end ?? 'single'}`}
          title={props.title}
          start={props.start}
          end={props.end}
          onSave={props.onSave}
          onClose={props.onClose}
        />
      ) : null}
    </Modal>
  );
}

function SheetContent({ title, start, end, onSave, onClose }: Omit<Props, 'visible'>) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const [draftStart, setDraftStart] = useState(start);
  const [draftEnd, setDraftEnd] = useState(end ?? start);
  const [editingEnd, setEditingEnd] = useState(false);

  const isRange = end !== undefined;
  const current = editingEnd ? draftEnd : draftStart;
  const setCurrent = (minutes: number) => {
    if (editingEnd) setDraftEnd(minutes);
    else setDraftStart(minutes);
  };

  const save = () => {
    haptic.confirm();
    onSave(
      draftStart,
      isRange ? Math.min(1440, Math.max(draftStart + 30, draftEnd)) : undefined,
    );
  };

  return (
    <View style={styles.overlay}>
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityLabel={t('plan.closePicker')}
      />
      <View
        style={[
          styles.sheet,
          { paddingBottom: Math.max(insets.bottom, spacing.lg) },
        ]}>
        <View style={styles.header}>
          <T variant="section">{title}</T>
          <Pressable
            onPress={onClose}
            hitSlop={12}
            accessibilityLabel={t('plan.closePicker')}
            style={styles.close}>
            <X size={20} strokeWidth={1.75} color={colors.ink60} />
          </Pressable>
        </View>

        {isRange ? (
          <SegmentedControl
            options={[
              { value: 'start', label: t('plan.start') },
              { value: 'end', label: t('plan.end') },
            ]}
            value={editingEnd ? 'end' : 'start'}
            onChange={(value) => setEditingEnd(value === 'end')}
            accessibilityLabel={t('plan.chooseTimeToChange')}
          />
        ) : null}

        <T variant="display" style={styles.preview} accessibilityLabel={formatClock(current)}>
          {formatClock(current)}
        </T>

        <ChipRow
          key={`hour-${editingEnd}`}
          label={t('plan.hour')}
          values={HOURS}
          value={Math.floor(current / 60)}
          format={(hour) => formatClock(hour * 60)}
          onSelect={(hour) => setCurrent(hour * 60 + (current % 60))}
        />
        <ChipRow
          key={`minute-${editingEnd}`}
          label={t('plan.minute')}
          values={MINUTES}
          value={current % 60}
          format={(minute) => String(minute).padStart(2, '0')}
          onSelect={(minute) => setCurrent(Math.floor(current / 60) * 60 + minute)}
        />

        <Button label={t('plan.saveTime')} variant="blue" fullWidth onPress={save} />
      </View>
    </View>
  );
}

interface ChipRowProps {
  label: string;
  values: number[];
  value: number;
  format: (value: number) => string;
  onSelect: (value: number) => void;
}

function ChipRow({ label, values, value, format, onSelect }: ChipRowProps) {
  const styles = useThemedStyles(makeStyles);
  const ref = useRef<ScrollViewInstance>(null);

  return (
    <View style={styles.field}>
      <T variant="caption" tone="muted">
        {label}
      </T>
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
        onLayout={() => {
          const index = values.indexOf(value);
          ref.current?.scrollTo({
            x: Math.max(0, index * CHIP_STEP - 80),
            y: 0,
            animated: false,
          });
        }}>
        {values.map((item) => {
          const selected = item === value;
          return (
            <Pressable
              key={item}
              onPress={() => {
                haptic.tap();
                onSelect(item);
              }}
              accessibilityRole="button"
              accessibilityLabel={format(item)}
              accessibilityState={{ selected }}
              style={[styles.chip, selected && styles.chipSelected]}>
              <T variant="body" style={selected ? styles.chipTextSelected : styles.chipText}>
                {format(item)}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: colors.ink20 },
  sheet: {
    backgroundColor: colors.creamLight,
    borderTopLeftRadius: radii.surface,
    borderTopRightRadius: radii.surface,
    paddingHorizontal: spacing.screen,
    paddingTop: spacing.lg,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  close: { padding: spacing.xs },
  preview: {
    fontSize: typeScale.display,
    lineHeight: 54,
    letterSpacing: -1.5,
    marginVertical: spacing.xs,
  },
  field: { gap: spacing.xs },
  chips: { paddingVertical: spacing.xs, gap: spacing.sm },
  chip: {
    width: 48,
    height: 44,
    borderRadius: radii.chip,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.blueSoft },
  chipText: { color: colors.ink40 },
  chipTextSelected: { color: colors.blueDeep },
});
