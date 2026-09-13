import { ImageSourcePropType } from 'react-native';
import { colors } from './theme';

export interface ActivityTheme {
  primaryColor: string;
  secondaryColor: string;
  lightColor: string;
  backgroundImage?: ImageSourcePropType;
}

export const getActivityTheme = (typeIdentifier?: string): ActivityTheme => {
  switch (typeIdentifier) {
    case 'TREE_PLANTATION':
      return {
        primaryColor: '#397d26', // darker green as shown in the button
        secondaryColor: '#16A34A',
        lightColor: '#eef8eb',
        backgroundImage: require('../../assets/expo.icon/Assets/tree_plantation_screen_bg.png'),
      };
    case 'WASTE_DISPOSAL':
      return {
        primaryColor: '#0E7490', // teal: clean water, clean streets
        secondaryColor: '#0891B2',
        lightColor: '#ECFEFF',
      };
    // Default fallback
    default:
      return {
        primaryColor: colors.primary,
        secondaryColor: colors.surface,
        lightColor: '#f1f5f9',
      };
  }
};
