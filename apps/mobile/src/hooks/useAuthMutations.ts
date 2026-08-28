import { useMutation } from '@tanstack/react-query';
import { authApi } from '../api/auth.api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { Alert } from 'react-native';

export function useSignupMutation() {
  return useMutation({
    mutationFn: authApi.signup,
    onError: (error: Error) => {
      Alert.alert("Signup Failed", error.message);
    }
  });
}

export function useVerifyOtpMutation() {
  const router = useRouter();
  return useMutation({
    mutationFn: authApi.verifyOtp,
    onSuccess: () => {
      // Once verified, push user to login
      router.replace('/(auth)/login');
    },
    onError: (error: Error) => {
      Alert.alert("Verification Failed", error.message);
    }
  });
}

export function useSendLoginOtpMutation() {
  return useMutation({
    mutationFn: authApi.sendLoginOtp,
    onError: (error: Error) => {
      Alert.alert("Failed to send OTP", error.message);
    }
  });
}

export function useLoginMutation() {
  const router = useRouter();
  return useMutation({
    mutationFn: authApi.login,
    onSuccess: async (data) => {
      if (data.data?.token) {
        await AsyncStorage.setItem('jwt_token', data.data.token);
        console.log("Logged in successfully. Token saved.");
        router.replace('/(main)');
      }
    },
    onError: (error: Error) => {
      Alert.alert("Login Failed", error.message);
    }
  });
}

export function useForgotPasswordMutation() {
  const router = useRouter();
  return useMutation({
    mutationFn: authApi.forgotPassword,
    onSuccess: (data) => {
      // route to reset password screen with the phone number
      router.push({
        pathname: '/(auth)/reset-password',
        params: { phone: data.data.identifier }
      });
    },
    onError: (error: Error) => {
      Alert.alert("Failed", error.message);
    }
  });
}

export function useResetPasswordMutation() {
  const router = useRouter();
  return useMutation({
    mutationFn: authApi.resetPassword,
    onSuccess: () => {
      Alert.alert("Success", "Password has been reset successfully. Please login.");
      router.replace('/(auth)/login');
    },
    onError: (error: Error) => {
      Alert.alert("Failed to reset password", error.message);
    }
  });
}
