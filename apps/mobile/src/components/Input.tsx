import React, { useState } from 'react';
import { TextInput as RNTextInput, TextInputProps as RNTextInputProps, View, StyleSheet, TouchableOpacity, StyleProp, ViewStyle } from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { theme } from '../styles/theme';
import { Text } from './Text';

interface InputProps extends Omit<RNTextInputProps, 'style'> {
  label?: string;
  error?: string;
  style?: StyleProp<ViewStyle>;
}

export function Input({ label, error, style, secureTextEntry, ...props }: InputProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const isPassword = secureTextEntry !== undefined;
  const isSecure = isPassword ? !isPasswordVisible : false;

  return (
    <View style={[styles.container, style]}>
      {label && (
        <Text 
          variant="cardInfo" 
          weight={isFocused ? 'bold' : 'medium'} 
          color={isFocused ? 'primary' : 'text'} 
          style={styles.label}
        >
          {label}
        </Text>
      )}
      
      <View style={[
        styles.inputContainer,
        isFocused ? styles.inputFocused : null,
        error ? styles.inputError : null,
      ]}>
        <RNTextInput
          style={styles.input}
          placeholderTextColor={theme.colors.textSecondary}
          secureTextEntry={isSecure}
          onFocus={() => setIsFocused(true)}
          onBlur={() => setIsFocused(false)}
          {...props}
        />
        {isPassword && (
          <TouchableOpacity 
            style={styles.iconContainer} 
            onPress={() => setIsPasswordVisible(!isPasswordVisible)}
            activeOpacity={0.7}
          >
            <Ionicons 
              name={isPasswordVisible ? "eye-off" : "eye"} 
              size={20} 
              color={theme.colors.textSecondary} 
            />
          </TouchableOpacity>
        )}
      </View>
      
      {error && (
        <Text variant="small" color="error" style={styles.errorText}>
          {error}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: theme.spacing.lg,
  },
  label: {
    marginBottom: theme.spacing.xs,
  },
  inputContainer: {
    height: 56, 
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm, // sharper corners
    backgroundColor: theme.colors.background,
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputFocused: {
    borderColor: theme.colors.primary,
    borderWidth: 2, 
  },
  inputError: {
    borderColor: theme.colors.error,
  },
  input: {
    flex: 1,
    height: '100%',
    paddingHorizontal: theme.spacing.md,
    fontFamily: theme.typography.variants.paragraph.fontFamily,
    fontSize: theme.typography.variants.paragraph.fontSize,
    color: theme.colors.text,
  },
  iconContainer: {
    paddingHorizontal: theme.spacing.md,
    height: '100%',
    justifyContent: 'center',
  },
  errorText: {
    marginTop: theme.spacing.xs,
  }
});
