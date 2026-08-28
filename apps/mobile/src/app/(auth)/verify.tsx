import React from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { VerifyOtpSchema, type VerifyOtpDto, type LoginDto } from '@repo/shared';
import { useVerifyOtpMutation, useLoginMutation } from '../../hooks/useAuthMutations';
import { Text } from '../../components/Text';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { theme } from '../../styles/theme';

export default function VerifyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ mode: 'login' | 'signup'; phone: string; hasEmail?: string }>();
  
  const mode = params.mode || 'login';
  const hasEmail = params.hasEmail === 'true';

  const verifyOtpMutation = useVerifyOtpMutation();
  const loginMutation = useLoginMutation();

  // For signup verification, we use VerifyOtpSchema
  // For login verification, it is actually the LoginSchema again but with otp provided
  
  const { control, handleSubmit, formState: { errors } } = useForm<any>({
    // If it's signup, validate strictly against VerifyOtpSchema which expects phoneOtp
    resolver: mode === 'signup' ? zodResolver(VerifyOtpSchema) : undefined,
    defaultValues: { phone: params.phone, phoneOtp: '', emailOtp: '', otp: '' }
  });

  const onSubmit = (data: any) => {
    if (mode === 'login') {
      const loginPayload: LoginDto = { phone: params.phone, otp: data.otp };
      loginMutation.mutate(loginPayload);
    } else {
      const verifyPayload: VerifyOtpDto = { 
        phone: params.phone, 
        phoneOtp: data.phoneOtp, 
        emailOtp: hasEmail ? data.emailOtp : undefined 
      };
      verifyOtpMutation.mutate(verifyPayload);
    }
  };

  const isPending = verifyOtpMutation.isPending || loginMutation.isPending;

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView 
        style={styles.keyboardView}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topBar}>
          <TouchableOpacity onPress={() => router.back()} style={styles.closeButton}>
            <Ionicons name="arrow-back" size={24} color={theme.colors.text} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          
          <View style={styles.header}>
            <Text variant="heading" style={styles.title}>
              Verify your {mode === 'signup' && hasEmail ? 'accounts' : 'phone'}
            </Text>
            <Text variant="paragraph" color="textSecondary" style={styles.subtitle}>
              We sent a 6-digit code to {params.phone}.
              {mode === 'signup' && hasEmail && " We also sent a code to your email."}
            </Text>
          </View>

          <View style={styles.form}>
            {mode === 'login' ? (
              <Controller
                control={control}
                name="otp"
                render={({ field: { onChange, value } }) => (
                  <Input 
                    label="OTP Code"
                    placeholder="000000"
                    keyboardType="number-pad"
                    maxLength={6}
                    value={value}
                    onChangeText={onChange}
                    style={styles.otpInput}
                    error={errors.otp?.message as string}
                  />
                )}
              />
            ) : (
              <>
                <Controller
                  control={control}
                  name="phoneOtp"
                  render={({ field: { onChange, value } }) => (
                    <Input 
                      label="SMS OTP Code"
                      placeholder="000000"
                      keyboardType="number-pad"
                      maxLength={6}
                      value={value}
                      onChangeText={onChange}
                      style={styles.otpInput}
                      error={errors.phoneOtp?.message as string}
                    />
                  )}
                />

                {hasEmail && (
                  <Controller
                    control={control}
                    name="emailOtp"
                    render={({ field: { onChange, value } }) => (
                      <Input 
                        label="Email OTP Code"
                        placeholder="000000"
                        keyboardType="number-pad"
                        maxLength={6}
                        value={value}
                        onChangeText={onChange}
                        style={styles.otpInput}
                        error={errors.emailOtp?.message as string}
                      />
                    )}
                  />
                )}
              </>
            )}
          </View>

        </ScrollView>
        
        <View style={styles.bottomArea}>
          <Button 
            title={isPending ? "Verifying..." : "Verify & Continue"} 
            onPress={handleSubmit(onSubmit)} 
            disabled={isPending}
          />
          <TouchableOpacity style={styles.resendLink} activeOpacity={0.7}>
            <Text variant="cardInfo" color="primary" weight="bold" align="center">
              Didn't receive a code? Resend
            </Text>
          </TouchableOpacity>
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
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  closeButton: {
    padding: theme.spacing.xs,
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
    lineHeight: 22,
  },
  form: {
    marginBottom: theme.spacing.lg,
  },
  otpInput: {
    marginBottom: theme.spacing.md,
  },
  bottomArea: {
    padding: theme.spacing.lg,
    paddingBottom: Platform.OS === 'ios' ? 0 : theme.spacing.lg,
  },
  resendLink: {
    marginTop: theme.spacing.lg,
    padding: theme.spacing.xs,
  }
});
