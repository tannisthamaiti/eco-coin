import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, Link } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { LoginSchema, type LoginDto } from '@repo/shared';
import { useLoginMutation, useSendLoginOtpMutation } from '../../hooks/useAuthMutations';
import { Text } from '../../components/Text';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { theme } from '../../styles/theme';

export default function LoginScreen() {
  const router = useRouter();
  const [loginMethod, setLoginMethod] = useState<'password' | 'otp'>('password');
  
  const { control, handleSubmit, formState: { errors }, trigger, getValues } = useForm<LoginDto>({
    resolver: zodResolver(LoginSchema),
    defaultValues: { phone: '', password: '' } // Removed empty otp string to prevent zod length(6) failure
  });
  
  const loginMutation = useLoginMutation();
  const sendOtpMutation = useSendLoginOtpMutation();

  const handlePasswordLogin = (data: LoginDto) => {
    loginMutation.mutate(data);
  };

  const handleGetOtp = async () => {
    // Only validate the phone number to bypass the password/otp .refine requirements
    const isPhoneValid = await trigger('phone');
    if (isPhoneValid) {
      const phone = getValues('phone');
      sendOtpMutation.mutate({ phone }, {
        onSuccess: () => {
          router.push({
            pathname: '/(auth)/verify',
            params: { mode: 'login', phone }
          });
        }
      });
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView 
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} style={styles.closeButton}>
            <Ionicons name="close" size={24} color={theme.colors.text} />
          </TouchableOpacity>
          <View style={styles.closeButton} /> 
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          
          <View style={styles.header}>
            <Text variant="heading" style={styles.title}>
              Welcome back
            </Text>
            <Text variant="paragraph" color="textSecondary" style={styles.subtitle}>
              Sign in to your Eco-Coin account.
            </Text>
          </View>

          <View style={styles.toggleContainer}>
            <TouchableOpacity 
              style={[styles.toggleButton, loginMethod === 'password' && styles.toggleButtonActive]} 
              onPress={() => setLoginMethod('password')}
              activeOpacity={0.8}
            >
              <Text 
                variant="cardHeading" 
                color={loginMethod === 'password' ? 'primary' : 'textSecondary'}
              >
                Password
              </Text>
            </TouchableOpacity>
            <TouchableOpacity 
              style={[styles.toggleButton, loginMethod === 'otp' && styles.toggleButtonActive]} 
              onPress={() => setLoginMethod('otp')}
              activeOpacity={0.8}
            >
              <Text 
                variant="cardHeading" 
                color={loginMethod === 'otp' ? 'primary' : 'textSecondary'}
              >
                OTP Code
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.form}>
            <Controller
              control={control}
              name="phone"
              render={({ field: { onChange, value } }) => (
                <Input 
                  label="Phone Number"
                  placeholder="e.g. 9876543210"
                  keyboardType="phone-pad"
                  value={value}
                  onChangeText={onChange}
                  error={errors.phone?.message}
                />
              )}
            />

            {loginMethod === 'password' && (
              <View>
                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, value } }) => (
                    <Input 
                      label="Password"
                      placeholder="Enter your password"
                      secureTextEntry
                      value={value ?? ''}
                      onChangeText={onChange}
                      style={styles.passwordInput}
                      error={errors.password?.message}
                    />
                  )}
                />
                <Link href="/(auth)/forgot-password" asChild>
                  <TouchableOpacity style={styles.forgotPassword} activeOpacity={0.7}>
                    <Text variant="small" color="primary" weight="bold">Forgot Password?</Text>
                  </TouchableOpacity>
                </Link>
              </View>
            )}
          </View>

        </ScrollView>
        
        <View style={styles.bottomArea}>
          <Button 
            title={loginMethod === 'password' ? "Sign In" : "Get OTP"} 
            onPress={loginMethod === 'password' ? handleSubmit(handlePasswordLogin) : handleGetOtp} 
            disabled={loginMutation.isPending || sendOtpMutation.isPending}
          />
          <View style={styles.footer}>
            <Text variant="cardInfo" color="textSecondary" align="center">
              Don't have an account?{' '}
              <Link href="/(auth)/signup" asChild>
                <Text variant="cardInfo" color="primary" weight="bold">Sign up here</Text>
              </Link>
            </Text>
          </View>
        </View>

      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  keyboardView: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  closeButton: {
    padding: theme.spacing.xs,
    width: 40,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  header: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.xl,
  },
  title: {
    marginBottom: theme.spacing.xs,
  },
  subtitle: {
    marginTop: theme.spacing.xs,
  },
  toggleContainer: {
    flexDirection: 'row',
    marginBottom: theme.spacing.xl,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  toggleButton: {
    flex: 1,
    paddingVertical: theme.spacing.md,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  toggleButtonActive: {
    borderBottomColor: theme.colors.primary,
  },
  form: {
    marginBottom: theme.spacing.lg,
  },
  passwordInput: {
    marginBottom: theme.spacing.sm,
  },
  forgotPassword: {
    alignSelf: 'flex-end',
    marginBottom: theme.spacing.lg,
    padding: theme.spacing.xs,
  },
  bottomArea: {
    padding: theme.spacing.lg,
    paddingBottom: Platform.OS === 'ios' ? 0 : theme.spacing.lg,
  },
  footer: {
    marginTop: theme.spacing.lg,
    marginBottom: theme.spacing.md,
  }
});
