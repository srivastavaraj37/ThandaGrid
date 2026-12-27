import { StyleSheet, View } from 'react-native';
import { T } from '@/components/ui/T';
import { useTranslation } from '@/i18n';

/** A suggestion only: the puck does not control the family's ceiling fan. */
export function FanTip() {
  const { t } = useTranslation();
  return (
    <View style={styles.row}>
      <T variant="section">{t('home.fanTitle')}</T>
      <T variant="caption" tone="muted">
        {t('home.fanTip')}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({ row: { minHeight: 64, justifyContent: 'center', gap: 2 } });
