import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useColors } from '@/theme';
import { haptic } from '@/lib/haptics';
import { T } from '@/components/ui/T';

const HEIGHT = 150;
const PADDING_Y = 16;
/** room at both ends, so the first and last month and their names are fully visible */
const PADDING_X = 20;
const LABELS = 24;
const NOTES = 20;

interface Point {
  x: number;
  y: number;
}

interface Props {
  values: number[];
  labels: string[];
  /** a second small line under each label, such as the day's highest temperature */
  notes?: string[];
  selected: number | null;
  onSelect: (index: number) => void;
  accessibilityLabelFor?: (index: number) => string;
}

/** Catmull-Rom points turned into cubic curves, so the line stays soft and smooth. */
function smoothLine(points: Point[]): string {
  if (points.length === 0) return '';
  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const previous = points[i - 1] ?? points[i];
    const current = points[i];
    const next = points[i + 1];
    const after = points[i + 2] ?? next;
    const c1x = current.x + (next.x - previous.x) / 6;
    const c1y = current.y + (next.y - previous.y) / 6;
    const c2x = next.x - (after.x - current.x) / 6;
    const c2y = next.y - (after.y - current.y) / 6;
    path += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${next.x} ${next.y}`;
  }
  return path;
}

export function SavingsChart({ values, labels, notes, selected, onSelect, accessibilityLabelFor }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(320);

  const { points, step, line, area } = useMemo(() => {
    // from zero, so a small month looks small, not empty
    const max = Math.max(...values, 1);
    const gap = Math.max(1, width - PADDING_X * 2) / Math.max(1, values.length - 1);
    const mapped = values.map((value, index) => ({
      x: PADDING_X + index * gap,
      y: PADDING_Y + (1 - value / max) * (HEIGHT - PADDING_Y),
    }));
    const path = smoothLine(mapped);
    const last = mapped[mapped.length - 1];
    return {
      points: mapped,
      step: gap,
      line: path,
      area: last ? `${path} L ${last.x} ${HEIGHT} L ${PADDING_X} ${HEIGHT} Z` : '',
    };
  }, [values, width]);

  return (
    <View
      style={[styles.chart, notes && styles.chartWithNotes]}
      onLayout={(event) => setWidth(Math.max(1, event.nativeEvent.layout.width))}>
      <Svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`}>
        <Defs>
          <LinearGradient id="savingsFill" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={colors.lightBlue} stopOpacity="0.55" />
            <Stop offset="100%" stopColor={colors.lightBlue} stopOpacity="0.04" />
          </LinearGradient>
        </Defs>
        <Path d={area} fill="url(#savingsFill)" />
        <Path
          d={line}
          fill="none"
          stroke={colors.blue}
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {selected !== null && points[selected] ? (
          <Circle
            cx={points[selected].x}
            cy={points[selected].y}
            r={5.5}
            fill={colors.blue}
            stroke={colors.creamLight}
            strokeWidth={2}
            pointerEvents="none"
          />
        ) : null}
      </Svg>
      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        {points.map((point, index) => {
          const x = Math.max(0, point.x - step / 2);
          const touchWidth = Math.min(step, width - x);
          return (
            <Pressable
              key={`${labels[index]}-${index}`}
              accessibilityRole="button"
              accessibilityLabel={
                accessibilityLabelFor?.(index) ?? `${labels[index]}, ${values[index]} rupees saved`
              }
              onPress={() => {
                haptic.tap();
                onSelect(index);
              }}
              style={[styles.hitTarget, { left: x, width: touchWidth }]}
            />
          );
        })}
        {points.map((point, index) => (
          <T
            key={`name-${labels[index]}-${index}`}
            variant="caption"
            tone={index === selected ? 'blue' : 'muted'}
            numberOfLines={1}
            style={[styles.label, { left: point.x - step / 2, width: step }]}>
            {labels[index]}
          </T>
        ))}
        {notes
          ? points.map((point, index) => (
              <T
                key={`note-${index}`}
                variant="caption"
                tone={index === selected ? 'blue' : 'faint'}
                numberOfLines={1}
                style={[styles.label, styles.note, { left: point.x - step / 2, width: step }]}>
                {notes[index]}
              </T>
            ))
          : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { height: HEIGHT + LABELS },
  chartWithNotes: { height: HEIGHT + LABELS + NOTES },
  hitTarget: { position: 'absolute', top: 0, height: HEIGHT + LABELS },
  label: { position: 'absolute', top: HEIGHT + 4, textAlign: 'center', pointerEvents: 'none' },
  note: { top: HEIGHT + 4 + NOTES },
});
