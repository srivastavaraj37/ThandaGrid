import { Switch } from 'react-native';
import { useTheme } from '@/theme';

interface Props {
  value: boolean;
  onValueChange: (value: boolean) => void;
  accessibilityLabel: string;
}

const KNOB = '#FFFFFF';

/** The on/off switch. The knob is always white; on is blue, off is grey, and both stay clear in the dark theme. */
export function Toggle(props: Props) {
  const { colors } = useTheme();
  return (
    <Switch
      {...props}
      trackColor={{ false: colors.switchOff, true: colors.switchOn }}
      thumbColor={KNOB}
      ios_backgroundColor={colors.switchOff}
      // the website copy of the app has its own colour for the knob when it is on
      {...({ activeThumbColor: KNOB } as object)}
    />
  );
}
