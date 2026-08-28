import React from 'react';
import { Text as RNText, TextProps as RNTextProps } from 'react-native';
import { theme } from '../styles/theme';

interface TextProps extends RNTextProps {
  variant?: keyof typeof theme.typography.variants;
  color?: keyof typeof theme.colors;
  align?: 'left' | 'center' | 'right';
  weight?: 'regular' | 'medium' | 'bold'; 
}

export function Text({ 
  variant = 'paragraph', 
  color = 'text', 
  align = 'left',
  weight,
  style, 
  ...props 
}: TextProps) {
  const variantStyle = theme.typography.variants[variant];
  const fontFamily = weight ? theme.typography.fontFamily[weight] : variantStyle.fontFamily;

  return (
    <RNText
      style={[
        {
          fontSize: variantStyle.fontSize,
          fontFamily: fontFamily,
          color: theme.colors[color],
          textAlign: align,
        },
        style,
      ]}
      {...props}
    />
  );
}
