import React from 'react';
import { TouchableOpacity, StyleSheet, ActivityIndicator, TouchableOpacityProps, View } from 'react-native';
import { theme } from '../styles/theme';
import { Text } from './Text';

interface ButtonProps extends TouchableOpacityProps {
  title: string;
  variant?: 'primary' | 'secondary' | 'outline';
  isLoading?: boolean;
  icon?: React.ReactNode;
}

export function Button({ 
  title, 
  variant = 'primary', 
  isLoading = false, 
  icon,
  style, 
  disabled, 
  ...props 
}: ButtonProps) {
  
  const getBackgroundColor = () => {
    if (disabled) return theme.colors.border;
    if (variant === 'secondary') return theme.colors.surface;
    if (variant === 'outline') return 'transparent';
    return theme.colors.primary; // primary
  };

  const getTextColor = () => {
    if (disabled) return 'textSecondary';
    if (variant === 'secondary') return 'text';
    if (variant === 'outline') return 'primary';
    return 'white'; // primary
  };

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      disabled={disabled || isLoading}
      style={[
        styles.button,
        { backgroundColor: getBackgroundColor() },
        variant === 'outline' && styles.outline,
        style,
      ]}
      {...props}
    >
      {isLoading ? (
        <ActivityIndicator color={variant === 'primary' ? theme.colors.white : theme.colors.primary} />
      ) : (
        <View style={styles.contentRow}>
          {icon && <View style={styles.iconContainer}>{icon}</View>}
          <Text variant="cardHeading" color={getTextColor()} align="center">
            {title}
          </Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  button: {
    height: 56,
    borderRadius: theme.borderRadius.full,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
  },
  outline: {
    borderWidth: 1,
    borderColor: theme.colors.primary,
  },
  contentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconContainer: {
    marginRight: theme.spacing.sm,
  }
});
