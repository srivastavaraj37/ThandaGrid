import { useRef, useState } from 'react';
import { router } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  Image,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';
import { Button } from '@/components/ui/Button';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { T } from '@/components/ui/T';
import { haptic } from '@/lib/haptics';
import { useTranslation, type TranslationKey } from '@/i18n';
import { useApp } from '@/state/AppProvider';
import { radii, spacing, type Palette, useThemedStyles } from '@/theme';

interface Slide {
  kind: string;
  picture: number;
  title: TranslationKey;
  body: TranslationKey;
}

const SLIDES: Slide[] = [
  { kind: 'peak', picture: require('../../assets/welcome/evening.webp'), title: 'onboarding.problemTitle', body: 'onboarding.problemBody' },
  { kind: 'how', picture: require('../../assets/welcome/comfort.webp'), title: 'onboarding.howTitle', body: 'onboarding.howBody' },
  { kind: 'privacy', picture: require('../../assets/welcome/puck.webp'), title: 'onboarding.privacyTitle', body: 'onboarding.privacyBody' },
];

export default function WelcomeScreen() {
  const styles = useThemedStyles(makeStyles);
  const { t } = useTranslation();
  const { completeWelcome, settings, updateSettings } = useApp();
  const { width } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [index, setIndex] = useState(0);

  const goNext = () => {
    if (index < SLIDES.length - 1) {
      scrollRef.current?.scrollTo({ x: width * (index + 1), animated: true });
      setIndex(index + 1);
      haptic.tap();
      return;
    }
    haptic.confirm();
    completeWelcome();
    router.replace('/sign-in');
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      {/* Language first, so every slide after this is in the family's own language. */}
      <View style={styles.langBar}>
        <SegmentedControl
          options={[
            { value: 'hindi', label: 'हिन्दी' },
            { value: 'tamil', label: 'தமிழ்' },
            { value: 'english', label: 'English' },
          ]}
          value={settings.language}
          onChange={(language) => updateSettings({ language })}
          accessibilityLabel={t('onboarding.chooseLanguage')}
        />
      </View>
      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={({ nativeEvent }) => {
          const next = Math.round(nativeEvent.contentOffset.x / width);
          setIndex(Math.min(SLIDES.length - 1, Math.max(0, next)));
        }}
        style={styles.pager}>
        {SLIDES.map((slide, slideIndex) => (
          <View key={slide.kind} style={[styles.slide, { width }]}>
            <View
              style={styles.shape}
              accessibilityLabel={t('onboarding.progress', {
                current: slideIndex + 1,
                total: SLIDES.length,
              })}>
              <Image source={slide.picture} resizeMode="cover" style={styles.picture} accessible={false} />
            </View>
            <View style={styles.copy}>
              <T variant="title">{t(slide.title)}</T>
              <T variant="body" tone="muted">
                {t(slide.body)}
              </T>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dots} accessibilityElementsHidden>
          {SLIDES.map((slide, dotIndex) => (
            <View
              key={slide.kind}
              style={[styles.dot, dotIndex === index && styles.dotActive]}
            />
          ))}
        </View>
        <Button
          label={index === SLIDES.length - 1 ? t('onboarding.getStarted') : t('onboarding.next')}
          onPress={goNext}
          fullWidth
        />
      </View>
    </SafeAreaView>
  );
}

const makeStyles = (colors: Palette) => StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.cream },
  pager: { flex: 1 },
  langBar: { paddingHorizontal: spacing.screen, paddingTop: spacing.md, gap: spacing.xs },
  slide: { flex: 1, paddingHorizontal: spacing.screen, paddingVertical: spacing.lg, gap: spacing.lg },
  shape: { flex: 1, borderRadius: radii.surface, overflow: 'hidden', backgroundColor: colors.creamDeep },
  picture: { width: '100%', height: '100%' },
  copy: { gap: spacing.xs, minHeight: 104 },
  footer: {
    paddingHorizontal: spacing.screen,
    paddingBottom: spacing.lg,
    gap: spacing.lg,
  },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: spacing.xs },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.creamDeep,
  },
  dotActive: { width: 24, backgroundColor: colors.blue },
});
