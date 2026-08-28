import React from 'react';
import { View, StyleSheet, ActivityIndicator, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Text } from './Text';
import { Button } from './Button';
import { theme } from '../styles/theme';
import { useUserProfiles } from '../hooks/useUser';
import { Ionicons } from '@expo/vector-icons'; 
import { useProfileStore } from '../store/profileStore'; 

interface ProfileGateProps {
  children: React.ReactNode;
}

export function ProfileGate({ children }: ProfileGateProps) {
  const router = useRouter();
  const { data, isLoading, error } = useUserProfiles();
  const { activeProfileId, setActiveProfile } = useProfileStore();

  if (isLoading) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <ActivityIndicator size="large" color={theme.colors.primary} />
      </SafeAreaView>
    );
  }

  if (error || !data) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <Text color="error">Failed to load user data</Text>
      </SafeAreaView>
    );
  }

  const profiles = data.profiles || [];
  
  if (profiles.length === 0) {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <View style={styles.placeholderImage}>
          <Ionicons name="person-add-outline" size={80} color={theme.colors.primary} />
        </View>
        <Text variant="heading" style={styles.title}>Welcome to Eco-Coin</Text>
        <Text variant="paragraph" color="textSecondary" style={styles.subtitle}>
          You don't have an active profile yet. Apply for a new profile to get started!
        </Text>
        <Button 
          title="Apply for New Profile" 
          onPress={() => router.push('/create-profile')} 
          style={styles.actionButton}
        />
      </SafeAreaView>
    );
  }

  // Find the selected profile or fallback to the first one
  const selectedProfile = activeProfileId 
    ? profiles.find(p => p.accountId === activeProfileId) || profiles[0]
    : profiles[0];

  // If there wasn't an active profile set in the store, let's sync it
  if (!activeProfileId && selectedProfile) {
    // We defer this so it doesn't cause a React render state warning during render
    setTimeout(() => setActiveProfile(selectedProfile.accountId), 0);
  }

  if (selectedProfile.status !== 'APPROVED') {
    return (
      <SafeAreaView style={styles.centerContainer}>
        <Image 
          source={require('../../assets/expo.icon/Assets/waiting-verification.png')} 
          style={styles.customImage}
          resizeMode="contain"
        />
        <Text variant="heading" style={styles.title}>Profile Pending</Text>
        <Text variant="paragraph" color="textSecondary" style={styles.subtitle}>
          Your account is currently {selectedProfile.status.toLowerCase()}. Please wait for approval or switch to another verified account from your Profile tab.
        </Text>
        <Button 
          title="Go to Profile Tab" 
          variant="outline"
          onPress={() => router.push('/(main)')} 
          style={styles.actionButton}
        />
      </SafeAreaView>
    );
  }

  return <>{children}</>;
}

const styles = StyleSheet.create({
  centerContainer: {
    flex: 1,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.xl,
  },
  placeholderImage: {
    width: 160,
    height: 160,
    borderRadius: 80,
    backgroundColor: theme.colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: theme.spacing.xl,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  customImage: {
    width: 400,
    height: 400,
    marginBottom: theme.spacing.xl,
  },
  title: {
    marginBottom: theme.spacing.sm,
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginBottom: theme.spacing.xl,
  },
  actionButton: {
    width: '100%',
    maxWidth: 300,
  }
});
