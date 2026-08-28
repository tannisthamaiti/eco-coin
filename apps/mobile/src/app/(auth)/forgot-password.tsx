import React from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ForgotPasswordSchema, type ForgotPasswordDto } from '@repo/shared';
import { useForgotPasswordMutation } from '../../hooks/useAuthMutations';
import { Text } from '../../components/Text';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { theme } from '../../styles/theme';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const mutation = useForgotPasswordMutation();

  const { control, handleSubmit, formState: { errors } } = useForm<ForgotPasswordDto>({
    resolver: zodResolver(ForgotPasswordSchema),
    defaultValues: { phone: '' }
  });

  const onSubmit = (data: ForgotPasswordDto) => {
    mutation.mutate(data);
  };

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
              Reset Password
            </Text>
            <Text variant="paragraph" color="textSecondary" style={styles.subtitle}>
              Enter your registered phone number. We'll send you an OTP to reset your password.
            </Text>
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
          </View>

        </ScrollView>
        
        <View style={styles.bottomArea}>
          <Button 
            title={mutation.isPending ? "Sending OTP..." : "Send Reset OTP"} 
            onPress={handleSubmit(onSubmit)} 
            disabled={mutation.isPending}
          />
        </View>

      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: theme.colors.background },
  keyboardView: { flex: 1 },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.spacing.lg, paddingVertical: theme.spacing.md },
  closeButton: { padding: theme.spacing.xs },
  scrollContent: { flexGrow: 1, paddingHorizontal: theme.spacing.lg, paddingBottom: theme.spacing.xxl },
  header: { marginTop: theme.spacing.md, marginBottom: theme.spacing.xl },
  title: { marginBottom: theme.spacing.xs },
  subtitle: { marginTop: theme.spacing.xs, lineHeight: 22 },
  form: { marginBottom: theme.spacing.lg },
  bottomArea: { padding: theme.spacing.lg, paddingBottom: Platform.OS === 'ios' ? 0 : theme.spacing.lg }
});
