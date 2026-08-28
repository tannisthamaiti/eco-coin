import React from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ResetPasswordSchema, type ResetPasswordDto } from '@repo/shared';
import { useResetPasswordMutation } from '../../hooks/useAuthMutations';
import { Text } from '../../components/Text';
import { Input } from '../../components/Input';
import { Button } from '../../components/Button';
import { theme } from '../../styles/theme';

export default function ResetPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ phone: string }>();
  const mutation = useResetPasswordMutation();

  const { control, handleSubmit, formState: { errors } } = useForm<ResetPasswordDto>({
    resolver: zodResolver(ResetPasswordSchema),
    defaultValues: { identifier: params.phone || '', token: '', newPassword: '' }
  });

  const onSubmit = (data: ResetPasswordDto) => {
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
              We sent a 6-digit OTP code to {params.phone}. Please enter it below along with your new password.
            </Text>
          </View>

          <View style={styles.form}>
            <Controller
              control={control}
              name="token"
              render={({ field: { onChange, value } }) => (
                <Input 
                  label="OTP Code"
                  placeholder="000000"
                  keyboardType="number-pad"
                  maxLength={6}
                  value={value}
                  onChangeText={onChange}
                  error={errors.token?.message}
                  style={styles.inputSpacing}
                />
              )}
            />

            <Controller
              control={control}
              name="newPassword"
              render={({ field: { onChange, value } }) => (
                <Input 
                  label="New Password"
                  placeholder="Minimum 6 characters"
                  secureTextEntry
                  value={value}
                  onChangeText={onChange}
                  error={errors.newPassword?.message}
                />
              )}
            />
          </View>

        </ScrollView>
        
        <View style={styles.bottomArea}>
          <Button 
            title={mutation.isPending ? "Resetting..." : "Reset Password"} 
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
  inputSpacing: { marginBottom: theme.spacing.md },
  bottomArea: { padding: theme.spacing.lg, paddingBottom: Platform.OS === 'ios' ? 0 : theme.spacing.lg }
});
