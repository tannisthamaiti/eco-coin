import { Slot } from 'expo-router';
import {
  useFonts,
  NunitoSans_400Regular,
  NunitoSans_600SemiBold,
  NunitoSans_700Bold,
} from '@expo-google-fonts/nunito-sans';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * PrivyProvider is gone, along with the crypto shims it needed.
 *
 * Nothing had used Privy since the wallet started reading balances from the
 * database -- the provider was wrapping the whole app to serve no caller. It
 * was not merely dead weight: it demands a native application ID, so it threw
 * on any non-native target and took the entire tree down with it. The app
 * could not run on web at all, which is the cheapest way to check a change.
 *
 * The chain is not gone from the SYSTEM -- the API still mints when a wallet
 * exists. It is gone from the app, which no longer needs to know about it.
 *
 * To bring it back: reinstate the provider and the three shim imports
 * (fast-text-encoding, react-native-get-random-values, @ethersproject/shims),
 * which exist only for Privy and must come before it.
 */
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

  return (
    <QueryClientProvider client={queryClient}>
      <Slot />
    </QueryClientProvider>
  );
}
