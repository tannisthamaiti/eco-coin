import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useProfileStore } from '../store/profileStore';
import { Platform } from 'react-native';

// For Android emulator, localhost is 10.0.2.2. For iOS simulator/web, it's localhost.
// Overridable via standard Expo env variable (e.g. in apps/mobile/.env)
const getBaseUrl = () => {
  console.log('[ENV CHECK] EXPO_PUBLIC_API_URL is:', process.env.EXPO_PUBLIC_API_URL);
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  if (Platform.OS === 'android') return 'http://10.0.2.2:3001/api/v1';
  return 'http://localhost:3001/api/v1';
};

export const apiClient = axios.create({
  baseURL: getBaseUrl(),
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request Interceptor: Automatically inject the JWT token if we have it
apiClient.interceptors.request.use(
  async (config) => {
    const fullUrl = config.baseURL ? `${config.baseURL}${config.url}` : config.url;
    console.log(`[API Request] --> ${config.method?.toUpperCase()} ${fullUrl}`);
    if (config.data) {
      const logData = { ...config.data };
      if (logData.password) logData.password = '***';
      console.log(`[API Payload]`, logData);
    }
    
    try {
      const token = await AsyncStorage.getItem('jwt_token');
      if (token && config.headers) {
        config.headers.Authorization = `Bearer ${token}`;
      }
    } catch (error) {
      console.error('Error fetching token for request:', error);
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Response Interceptor: Handle global errors like 401 Unauthorized
apiClient.interceptors.response.use(
  (response) => {
    console.log(`[API Response] <-- ${response.config.method?.toUpperCase()} ${response.config.url} [${response.status}]`);
    return response;
  },
  async (error) => {
    const url = error.config?.url || 'Unknown URL';
    const method = error.config?.method?.toUpperCase() || 'UNKNOWN';
    const status = error.response?.status || 'Network Error';
    console.error(`[API Error] <-- ${method} ${url} [${status}]`);
    if (error.response?.data) {
      console.error(`[API Error Data]:`, JSON.stringify(error.response.data, null, 2));
    } else {
      console.error(`[API Error Message]:`, error.message);
    }
    // If the server explicitly rejected our token, we should probably clear it.
    if (error.response?.status === 401) {
      try {
        await AsyncStorage.removeItem('jwt_token');
        // The selected profile belongs to the session being discarded.
        useProfileStore.getState().clearActiveProfile();
        // A full app redirection would normally happen via a global state mechanism 
        // or an Expo Router navigation ref, but clearing the token ensures the next 
        // boot throws them to the login screen.
      } catch (e) {
        console.error('Failed to wipe token on 401', e);
      }
    }
    
    // Extract the pristine ApiError string we configured on the backend
    const errorMessage = error.response?.data?.message || error.message || 'An unexpected error occurred';
    return Promise.reject(new Error(errorMessage));
  }
);
