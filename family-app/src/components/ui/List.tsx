import { Children, isValidElement, type ComponentType, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { haptic } from '@/lib/haptics';
import { radii, spacing, type Palette, useColors, useThemedStyles } from '@/theme';
import { T } from './T';

type IconProps = { size?: number; strokeWidth?: number; color?: string };

/** A titled group of rows on one card, with a hairline between them. */
export function ListGroup({ title, note, children }: { title?: string; note?: string; children: ReactNode }) {
  const styles = useThemedStyles(makeStyles);
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.group}>
      {title ? (
        <T variant="caption" tone="muted" style={styles.label}>
          {title}
        </T>
      ) : null}
      <View style={styles.card}>
        {rows.map((row, i) => (
          <View key={row.key} style={i > 0 && styles.divider}>
            {row}
          </View>
        ))}
      </View>
      {note ? (
        <T variant="caption" tone="faint" style={styles.label}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

interface RowProps {
  Icon?: ComponentType<IconProps>;
  title: string;
  note?: string;
  noteTone?: 'muted' | 'peach';
  /** what it is set to now, at the right */
  value?: string;
  valueTone?: 'muted' | 'blue';
  titleTone?: 'ink' | 'peach';
  /** a switch or a choice instead of a value */
  right?: ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  /** opens another page or a sheet */
  opens?: boolean;
}

export function ListRow({ Icon, title, note, noteTone = 'muted', value, valueTone = 'muted', titleTone = 'ink', right, onPress, disabled, opens = !!onPress }: RowProps) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const body = (
    <>
      {Icon ? (
        <View style={styles.icon}>
          <Icon size={19} strokeWidth={1.75} color={titleTone === 'peach' ? colors.peachDeep : colors.blueDeep} />
        </View>
      ) : null}
      <View style={styles.text}>
        <T variant="body" tone={titleTone} style={styles.title}>
          {title}
        </T>
        {note ? (
          <T variant="caption" tone={noteTone}>
            {note}
          </T>
        ) : null}
      </View>
      {value ? (
        <T variant="body" tone={valueTone} numberOfLines={1} style={styles.value}>
          {value}
        </T>
      ) : null}
      {right}
      {opens ? <ChevronRight size={18} strokeWidth={1.75} color={colors.ink40} /> : null}
    </>
  );
  if (!onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Pressable
      onPress={() => {
        haptic.tap();
        onPress();
      }}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      accessibilityLabel={value ? `${title}, ${value}` : title}
      accessibilityHint={note}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      {body}
    </Pressable>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    group: { gap: spacing.xs },
    label: { paddingHorizontal: spacing.md },
    card: { backgroundColor: colors.creamLight, borderRadius: radii.section - 4, paddingHorizontal: spacing.md },
    divider: { borderTopWidth: 1, borderTopColor: colors.ink08 },
    row: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
    pressed: { opacity: 0.6 },
    icon: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blueSoft },
    text: { flex: 1, gap: 1 },
    title: { lineHeight: 21 },
    value: { flexShrink: 0, maxWidth: '45%' },
  });
