import { View, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { useEffect } from 'react';
import { useRouter } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { authApi } from '../api/auth.api';

SplashScreen.preventAutoHideAsync();

export default function InitialSplashScreen() {
  const router = useRouter();

  useEffect(() => {
    const initializeApp = async () => {
      // Hide native splash screen seamlessly
      await SplashScreen.hideAsync();

      // Check for JWT token to determine routing
      try {
        const token = await AsyncStorage.getItem('jwt_token');
        
        // Simulating a brief delay so the user actually sees the splash screen
        setTimeout(async () => {
          if (token) {
            try {
              // Silently refresh token on boot to keep session alive indefinitely
              const res = await authApi.refreshToken(token);
              if (res.data?.token) {
                await AsyncStorage.setItem('jwt_token', res.data.token);
              }
              router.replace('/(main)'); 
            } catch (err) {
              console.error("Token refresh failed, forcing login", err);
              await AsyncStorage.removeItem('jwt_token');
              router.replace('/(auth)/login');
            }
          } else {
            router.replace('/(auth)/login'); 
          }
        }, 1500);
      } catch (e) {
        console.error("Failed to read token from storage");
      }
    };

    initializeApp();
  }, []);

  return (
    <View style={styles.container}>
      <Image
        source={require('../../assets/expo.icon/Assets/splash-screen.png')}
        style={styles.image}
        contentFit="cover"
        transition={500}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#ffffff',
    justifyContent: 'center',
    alignItems: 'center',
  },
  image: {
    width: 250,
    height: 250,
  }
});
