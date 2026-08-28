import 'fast-text-encoding';
import 'react-native-get-random-values';
import '@ethersproject/shims';
import { LogBox } from 'react-native';
import { Slot } from 'expo-router';

LogBox.ignoreLogs(['[Privy] No callback found for "privy:iframe:ready"']);
import { 
  useFonts, 
  NunitoSans_400Regular, 
  NunitoSans_600SemiBold, 
  NunitoSans_700Bold 
} from '@expo-google-fonts/nunito-sans';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PrivyProvider } from '@privy-io/expo';
import { sepolia } from 'viem/chains';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1, // Don't aggressively retry on mobile networks
      refetchOnWindowFocus: false, // Prevents excessive refetches when switching apps
    },
  },
});

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    NunitoSans_400Regular,
    NunitoSans_600SemiBold,
    NunitoSans_700Bold,
  });

  if (!fontsLoaded) {
    return null;
  }

  const privyAppId = process.env.EXPO_PUBLIC_PRIVY_APP_ID || '';
  const privyClientId = process.env.EXPO_PUBLIC_PRIVY_CLIENT_ID || '';

  return (
    <PrivyProvider
      appId={privyAppId}
      clientId={privyClientId}
      supportedChains={[sepolia]}
      config={{
        embedded: {
          ethereum: {
            createOnLogin: 'all-users',
          }
        },
      }}
    >
      <QueryClientProvider client={queryClient}>
        <Slot />
      </QueryClientProvider>
    </PrivyProvider>
  );
}
