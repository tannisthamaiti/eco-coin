import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { SignupSchema, type SignupDto } from '@repo/shared';
import { useSignupMutation } from '../../hooks/useAuthMutations';
import { Text } from '../../components/Text';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { theme } from '../../styles/theme';

export default function SignupScreen() {
  const router = useRouter();
  const [termsAccepted, setTermsAccepted] = useState(false);
  
  const { control, handleSubmit, formState: { errors } } = useForm<SignupDto>({
    resolver: zodResolver(SignupSchema),
    defaultValues: { name: '', phone: '', email: '', password: '' }
  });

  const signupMutation = useSignupMutation();

  const onSubmit = (data: SignupDto) => {
    if (!termsAccepted) return;
    signupMutation.mutate(data, {
      onSuccess: () => {
        router.push({
          pathname: '/(auth)/verify',
          params: { 
            mode: 'signup', 
            phone: data.phone, 
            hasEmail: data.email && data.email.trim().length > 0 ? 'true' : 'false' 
          }
        });
      }
    });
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
          <View style={styles.stepsContainer}>
            <View style={[styles.stepDot, styles.stepActive]} />
            <View style={styles.stepDot} />
            <View style={styles.stepDot} />
          </View>
          <View style={styles.closeButton} />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          
          <View style={styles.header}>
            <Text variant="heading" style={styles.title}>
              Create your account
            </Text>
          </View>

          <View style={styles.form}>
            <Controller
              control={control}
              name="name"
              render={({ field: { onChange, value } }) => (
                <Input 
                  label="Full Name"
                  placeholder="Full Name"
                  value={value}
                  onChangeText={onChange}
                  error={errors.name?.message}
                />
              )}
            />
            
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

            <Controller
              control={control}
              name="email"
              render={({ field: { onChange, value } }) => (
                <Input 
                  label="Email (Optional)"
                  placeholder="Email address"
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={value}
                  onChangeText={onChange}
                  error={errors.email?.message}
                />
              )}
            />

            <Controller
              control={control}
              name="password"
              render={({ field: { onChange, value } }) => (
                <Input 
                  label="Password"
                  placeholder="Minimum 6 characters"
                  secureTextEntry
                  value={value}
                  onChangeText={onChange}
                  error={errors.password?.message}
                />
              )}
            />
          </View>

          <TouchableOpacity 
            style={styles.checkboxContainer} 
            activeOpacity={0.8}
            onPress={() => setTermsAccepted(!termsAccepted)}
          >
            <Ionicons 
              name={termsAccepted ? "checkbox" : "square-outline"} 
              size={24} 
              color={termsAccepted ? theme.colors.primary : theme.colors.textSecondary} 
            />
            <Text variant="cardInfo" color="textSecondary" style={styles.checkboxText}>
              I certify that I am 18 years of age or older, and I agree to the <Text color="primary" variant="cardInfo">User Agreement</Text> and <Text color="primary" variant="cardInfo">Privacy Policy</Text>.
            </Text>
          </TouchableOpacity>

        </ScrollView>
        
        <View style={styles.bottomArea}>
          <Button 
            title={signupMutation.isPending ? "Creating..." : "Continue"} 
            onPress={handleSubmit(onSubmit)} 
            disabled={!termsAccepted || signupMutation.isPending}
          />
          <Text variant="small" color="textSecondary" align="center" style={styles.recaptchaText}>
            This site is protected by reCAPTCHA and the Google <Text color="primary" variant="small">Privacy Policy</Text> and <Text color="primary" variant="small">Terms of Service</Text> apply.
          </Text>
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
  stepsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  stepDot: {
    height: 4,
    width: 24,
    backgroundColor: theme.colors.border,
    borderRadius: 2,
  },
  stepActive: {
    backgroundColor: theme.colors.text,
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
  },
  form: {
    marginBottom: theme.spacing.lg,
  },
  checkboxContainer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.xl,
    paddingRight: theme.spacing.md,
  },
  checkboxText: {
    marginLeft: theme.spacing.md,
    flex: 1,
    lineHeight: 20,
  },
  bottomArea: {
    padding: theme.spacing.lg,
    paddingBottom: Platform.OS === 'ios' ? 0 : theme.spacing.lg,
  },
  recaptchaText: {
    marginTop: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
  }
});
