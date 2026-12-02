import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { useColors } from '@/theme';
import { haptic } from '@/lib/haptics';

const HEIGHT = 180;
const PADDING_Y = 16;

interface Point {
  x: number;
  y: number;
}

interface Props {
  values: number[];
  labels: string[];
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

export function SavingsChart({ values, labels, selected, onSelect, accessibilityLabelFor }: Props) {
  const colors = useColors();
  const [width, setWidth] = useState(320);

  const { points, step, line, area } = useMemo(() => {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min || 1;
    const gap = width / Math.max(1, values.length - 1);
    const mapped = values.map((value, index) => ({
      x: index * gap,
      y: PADDING_Y + (1 - (value - min) / range) * (HEIGHT - PADDING_Y * 2),
    }));
    const path = smoothLine(mapped);
    const last = mapped[mapped.length - 1];
    return {
      points: mapped,
      step: gap,
      line: path,
      area: last ? `${path} L ${last.x} ${HEIGHT} L 0 ${HEIGHT} Z` : '',
    };
  }, [values, width]);

  return (
    <View
      style={styles.chart}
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
          strokeWidth={3}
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
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  chart: { height: HEIGHT },
  hitTarget: { position: 'absolute', top: 0, height: HEIGHT },
});
