import { TabList, TabTrigger, Tabs, TabSlot } from 'expo-router/ui';
import { House, MessageCircle, SlidersHorizontal, TrendingDown } from 'lucide-react-native';
import { FloatingTabBar, TabButton } from '@/components/navigation/FloatingTabBar';
import { useTranslation } from '@/i18n';

export default function TabsLayout() {
  const { t } = useTranslation();

  return (
    <Tabs>
      <TabSlot />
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
