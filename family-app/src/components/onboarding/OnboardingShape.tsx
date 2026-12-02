import { View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useColors } from '@/theme';

export type OnboardingShapeKind = 'peak' | 'how' | 'privacy';

interface Props {
  kind: OnboardingShapeKind;
  size?: number;
}

/** One quiet, decorative shape per slide, never a person or a stock illustration. */
export function OnboardingShape({ kind, size = 248 }: Props) {
  const colors = useColors();
  return (
    <View importantForAccessibility="no-hide-descendants">
      <Svg width={size} height={size} viewBox="0 0 240 240">
        {kind === 'peak' && <Circle cx="120" cy="120" r="96" fill={colors.peach} />}
        {kind === 'how' && (
          <Rect x="24" y="44" width="192" height="152" rx="48" fill={colors.lightBlue} />
        )}
        {kind === 'privacy' && (
          <Path
            d="M120 24C174 24 216 66 216 120C216 174 174 216 120 216C66 216 24 174 24 120C24 66 66 24 120 24Z"
            fill={colors.lightBlueSoft}
          />
        )}
      </Svg>
    </View>
  );
}
