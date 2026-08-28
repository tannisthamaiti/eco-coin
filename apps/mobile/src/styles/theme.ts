export const colors = {
  primary: '#1831A6',
  primaryDark: '#0f1f6b',
  background: '#ffffff',
  surface: '#f3f4f6',
  text: '#111827',
  textSecondary: '#6B7280',
  border: '#E5E7EB',
  error: '#EF4444',
  warning: '#F59E0B',
  success: '#10B981',
  white: '#ffffff',
};

export const typography = {
  fontFamily: {
    regular: 'NunitoSans_400Regular',
    medium: 'NunitoSans_600SemiBold',
    bold: 'NunitoSans_700Bold',
  },
  variants: {
    display: {
      fontSize: 36,
      fontFamily: 'NunitoSans_700Bold',
    },
    heading: {
      fontSize: 28,
      fontFamily: 'NunitoSans_700Bold',
    },
    subheading: {
      fontSize: 20,
      fontFamily: 'NunitoSans_600SemiBold',
    },
    paragraph: {
      fontSize: 16,
      fontFamily: 'NunitoSans_400Regular',
    },
    cardHeading: {
      fontSize: 18,
      fontFamily: 'NunitoSans_700Bold',
    },
    cardInfo: {
      fontSize: 14,
      fontFamily: 'NunitoSans_400Regular',
    },
    small: {
      fontSize: 12,
      fontFamily: 'NunitoSans_400Regular',
    }
  }
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
};

export const borderRadius = {
  sm: 4,
  md: 8,
  lg: 12,
  xl: 16,
  full: 9999,
};

export const theme = {
  colors,
  typography,
  spacing,
  borderRadius,
};
