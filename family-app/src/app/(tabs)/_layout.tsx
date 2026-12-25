import { TabList, TabTrigger, Tabs, TabSlot } from 'expo-router/ui';
import { Platform } from 'react-native';
import { House, MessageCircle, SlidersHorizontal, TrendingDown } from 'lucide-react-native';
import { FloatingTabBar, TabButton } from '@/components/navigation/FloatingTabBar';
import { useTranslation } from '@/i18n';

/** In a browser the slot grows to its content, and then no page can scroll. This keeps it as tall as the screen. */
const slotStyle = Platform.OS === 'web' ? { flexShrink: 1, flexBasis: 0, minHeight: 0 } : undefined;

export default function TabsLayout() {
  const { t } = useTranslation();

  return (
    <Tabs>
      <TabSlot style={slotStyle} />
      <TabList asChild>
        <FloatingTabBar>
          <TabTrigger name="home" href="/" asChild>
            <TabButton label={t('tabs.home')} Icon={House} />
          </TabTrigger>
          <TabTrigger name="savings" href="/savings" asChild>
            <TabButton label={t('tabs.savings')} Icon={TrendingDown} />
          </TabTrigger>
          <TabTrigger name="saathi" href="/saathi" asChild>
            <TabButton label={t('tabs.saathi')} Icon={MessageCircle} />
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton label={t('tabs.settings')} Icon={SlidersHorizontal} />
          </TabTrigger>
        </FloatingTabBar>
      </TabList>
    </Tabs>
  );
}
