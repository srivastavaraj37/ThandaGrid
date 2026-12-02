import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import QRCode from 'qrcode';
import Svg, { Path, Rect } from 'react-native-svg';
import { radii, spacing, type Palette, useThemedStyles, useColors } from '@/theme';
import { T } from '@/components/ui/T';

interface Props {
  deviceId: string;
  size?: number;
}

/** Renders a real, scannable QR code for a ThandaPuck device ID. */
export function PuckQrCode({ deviceId, size = 200 }: Props) {
  const colors = useColors();
  const styles = useThemedStyles(makeStyles);
  const cleanId = deviceId.trim().toUpperCase() || 'PUCK-LIVING';
  const payload = `thandagrid://puck?id=${encodeURIComponent(cleanId)}`;

  const { count, path } = useMemo(() => {
    const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
    const n = qr.modules.size;
    let d = '';
    for (let row = 0; row < n; row += 1) {
      for (let col = 0; col < n; col += 1) {
        if (qr.modules.get(row, col)) {
          d += `M${col},${row}h1v1h-1z`;
        }
      }
    }
    return { count: n, path: d };
  }, [payload]);

  const quiet = 2;
  const viewSize = count + quiet * 2;

  return (
    <View style={styles.wrapper} accessible accessibilityLabel={`QR code for ${cleanId}`}>
      <View style={styles.frame}>
        <Svg width={size} height={size} viewBox={`-${quiet} -${quiet} ${viewSize} ${viewSize}`}>
          <Rect x={-quiet} y={-quiet} width={viewSize} height={viewSize} fill={colors.creamLight} />
          <Path d={path} fill={colors.ink} />
        </Svg>
      </View>
      <T variant="caption" tone="muted" style={styles.caption}>
        {payload}
      </T>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  wrapper: { alignItems: 'center', gap: spacing.sm },
  frame: {
    padding: spacing.md,
    borderRadius: radii.section,
    backgroundColor: colors.creamLight,
    borderWidth: 1,
    borderColor: colors.ink08,
  },
  caption: { textAlign: 'center' },
});
