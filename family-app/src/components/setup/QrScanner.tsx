import { useRef, useState } from 'react';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { StyleSheet, View } from 'react-native';
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';
import { useTranslation } from '@/i18n';
import { Button } from '@/components/ui/Button';
import { T } from '@/components/ui/T';

interface Props {
  /** Return false when the code is not a puck code: the camera keeps looking. */
  onScanned: (data: string) => boolean | void;
  onError: (kind: 'camera' | 'scan') => void;
}

/** QR preview with a soft frame; a demo code is always available as a fallback. */
export function QrScanner({ onScanned, onError }: Props) {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const [mountFailed, setMountFailed] = useState(false);
  const scanned = useRef(false);

  if (!permission) return <View style={styles.frameArea} />;

  if (!permission.granted) {
    return (
      <View style={styles.gate}>
        <T variant="section">{t('setup.scanCameraTitle')}</T>
        <T variant="body" tone="muted">
          {permission.canAskAgain ? t('setup.scanCameraBody') : t('setup.scanDenied')}
        </T>
        {permission.canAskAgain ? (
          <Button
            label={t('setup.scanCameraButton')}
            variant="quiet"
            fullWidth
            onPress={() => void requestPermission()}
          />
        ) : null}
      </View>
    );
  }

  if (mountFailed) {
    return (
      <View style={styles.gate}>
        <T variant="body" tone="muted">
          {t('setup.scanError')}
        </T>
      </View>
    );
  }

  return (
    <View style={styles.frameArea}>
      <CameraView
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        onBarcodeScanned={({ data }) => {
          if (scanned.current) return;
          scanned.current = true;
          if (onScanned(data) === false) {
            // not a puck code: look again shortly, so the right code can still be read
            setTimeout(() => {
              scanned.current = false;
            }, 1500);
          }
        }}
        onMountError={() => {
          setMountFailed(true);
          onError('scan');
        }}
      />
      <View style={styles.frame} pointerEvents="none" />
      <T variant="caption" tone="ink" style={styles.hint}>
        {t('setup.scanHint')}
      </T>
    </View>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  frameArea: {
    minHeight: 300,
    flex: 1,
    borderRadius: radii.section,
    overflow: 'hidden',
    backgroundColor: colors.creamLight,
    justifyContent: 'flex-end',
  },
  frame: {
    position: 'absolute',
    alignSelf: 'center',
    top: '22%',
    width: 220,
    height: 220,
    borderRadius: radii.control,
    borderWidth: 2,
    borderColor: colors.creamLight,
  },
  hint: {
    textAlign: 'center',
    color: colors.creamLight,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.lg,
    textShadowColor: colors.ink,
    textShadowRadius: 4,
  },
  gate: {
    minHeight: 300,
    flex: 1,
    borderRadius: radii.section,
    backgroundColor: colors.creamLight,
    padding: spacing.lg,
    justifyContent: 'center',
    gap: spacing.md,
  },
});
