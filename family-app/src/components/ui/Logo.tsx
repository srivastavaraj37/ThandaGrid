import { Image, StyleSheet, View } from 'react-native';
import { spacing } from '@/theme';
import { T } from './T';

/** The ThandaGrid logo, the same one as on the website: the white snowflake on brand green, with the name beside it. */
export function Logo({ size = 36 }: { size?: number }) {
  return (
    <View style={styles.row} accessible accessibilityRole="image" accessibilityLabel="ThandaGrid">
      <Image source={require('../../../assets/icon.png')} style={{ width: size, height: size }} />
      <T variant="section">ThandaGrid</T>
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm } });
