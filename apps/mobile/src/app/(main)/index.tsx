import React from 'react';
import { View, StyleSheet, ScrollView, ActivityIndicator, Alert, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../components/Text';
import { Button } from '../../components/Button';
import { NotificationsBell } from '../../components/NotificationsBell';
import { theme } from '../../styles/theme';
import { useUserProfiles } from '../../hooks/useUser';
import { useProfileStore } from '../../store/profileStore';
import { useQueryClient } from '@tanstack/react-query';

export default function ProfileScreen() {
  const router = useRouter();
  const { data, isLoading, error } = useUserProfiles();
  const { activeProfileId, setActiveProfile, clearActiveProfile } = useProfileStore();
  const queryClient = useQueryClient();

  const handleLogout = async () => {
    await AsyncStorage.removeItem('jwt_token');
    // activeProfileId is persisted to AsyncStorage, so without this it survives
    // logout and the next account inherits the previous one's account id --
    // which is how one user's participation ended up filed against another's
    // profile, and why "my participations" came back empty for them.
    clearActiveProfile();
    // Cached responses belong to the account that fetched them.
    queryClient.clear();
    router.replace('/(auth)/login');
  };

  const handleProfileSelect = (profile: any) => {
    if (activeProfileId === profile.accountId) return;
    
    Alert.alert(
      "Switch Account",
      `Are you sure you want to switch to account ${profile.accountId}?`,
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Switch", 
          onPress: () => {
            setActiveProfile(profile.accountId);
          }
        }
      ]
    );
  };

  const getInitials = (name: string) => name ? name.charAt(0).toUpperCase() : 'U';

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        
        {/* Header Section */}
        <View style={styles.headerContainer}>
          <View style={{ flex: 1 }}>
            <Text variant="display" weight="bold" style={styles.title}>
              Profile
            </Text>
            <Text color="textSecondary" style={styles.subtitle}>
              Manage your accounts and verification status.
            </Text>
          </View>

          <NotificationsBell />
        </View>
        
        {isLoading ? (
          <ActivityIndicator size="large" color={theme.colors.primary} style={styles.loader} />
        ) : error || !data ? (
          <Text color="error" style={{ textAlign: 'center', marginTop: 20 }}>Failed to load profile data</Text>
        ) : (
          <View style={{ width: '100%' }}>
            
            {/* Primary User Info */}
            <View style={styles.primaryInfoCard}>
              <View style={styles.avatarCircle}>
                <Text variant="heading" color="primary">{getInitials(data.user.name)}</Text>
              </View>
              <View style={styles.primaryInfoText}>
                <Text variant="heading" weight="bold" style={{ fontSize: 20, marginBottom: 4 }}>{data.user.name}</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Ionicons name="call-outline" size={14} color={theme.colors.textSecondary} style={{ marginRight: 4 }} />
                  <Text color="textSecondary" variant="small">{data.user.phone}</Text>
                </View>
              </View>
              <Ionicons name="finger-print-outline" size={48} color={theme.colors.primary} style={{ opacity: 0.8 }} />
            </View>

            <Text variant="cardHeading" weight="bold" style={{ marginBottom: theme.spacing.md, marginTop: theme.spacing.md }}>
              Your Accounts
            </Text>

            <View style={styles.profilesContainer}>
              {data.profiles && data.profiles.length > 0 ? (
                data.profiles.map(profile => {
                  const isActive = activeProfileId === profile.accountId;
                  const isApproved = profile.status === 'APPROVED';
                  const isAdmin = profile.role === 'ADMIN';

                  return (
                    <TouchableOpacity 
                      key={profile.accountId} 
                      style={[
                        styles.profileCard, 
                        isActive && styles.activeProfileCard
                      ]}
                      onPress={() => handleProfileSelect(profile)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.cardHeader}>
                        <View style={styles.cardIconCircle}>
                          <Ionicons 
                            name={isAdmin ? "business-outline" : "person-outline"} 
                            size={20} 
                            color={theme.colors.primary} 
                          />
                        </View>
                        <Text variant="subheading" weight="bold" style={styles.accountIdText}>
                          {profile.accountId}
                        </Text>
                        {isActive && (
                          <View style={styles.activePill}>
                            <Text variant="small" color="primary" weight="bold" style={{ fontSize: 10 }}>ACTIVE</Text>
                          </View>
                        )}
                      </View>

                      <View style={styles.cardMetaRow}>
                        <Text color="textSecondary" variant="small">Role: </Text>
                        <Text color="primary" variant="small">{profile.role}</Text>
                      </View>
                      
                      <View style={styles.cardMetaRow}>
                        <Text color="textSecondary" variant="small">Status: </Text>
                        <Text color={isApproved ? "success" : "warning"} variant="small">{profile.status}</Text>
                      </View>

                      <View style={styles.dashedLine} />

                      <Text variant="small" color="textSecondary" style={{ marginTop: 12, lineHeight: 18 }}>
                        {profile.address.village}, {profile.address.block}, {profile.address.district}, {profile.address.state}, {profile.address.country} - {profile.address.pincode}
                      </Text>
                      
                      <Text variant="small" color="textSecondary" style={{ marginTop: 8 }}>
                        {isApproved ? 'Assigned on: 12 Jul 2024' : 'Pending Verification'}
                      </Text>
                    </TouchableOpacity>
                  );
                })
              ) : (
                <Text variant="paragraph" color="textSecondary" style={{ textAlign: 'center', marginTop: 20 }}>
                  You don't have any profile accounts yet.
                </Text>
              )}
            </View>

            <View style={styles.buttonContainer}>
              <Button 
                title="Apply for New Profile" 
                onPress={() => router.push('/create-profile')} 
                icon={<Ionicons name="person-add-outline" size={20} color="white" />}
                style={{ marginBottom: theme.spacing.md }}
              />
              <Button 
                title="Log Out" 
                variant="outline" 
                onPress={handleLogout} 
                icon={<Ionicons name="log-out-outline" size={20} color={theme.colors.primary} />}
              />
            </View>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFC', // slightly off-white like the design
  },
  content: {
    padding: theme.spacing.xl,
  },
  headerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.xl,
  },
  title: {
    marginBottom: 4,
    color: '#0A1B3F',
  },
  subtitle: {
    paddingRight: theme.spacing.xl,
    lineHeight: 20,
  },
  settingsIcon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  loader: {
    marginVertical: theme.spacing.xxl,
  },
  primaryInfoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F4FF',
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: '#E1E9FF',
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#D6E2FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  primaryInfoText: {
    flex: 1,
  },
  profilesContainer: {
    width: '100%',
    marginBottom: theme.spacing.xl,
  },
  profileCard: {
    backgroundColor: '#FFFFFF',
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: '#E8ECEF',
  },
  activeProfileCard: {
    borderColor: theme.colors.primary,
    backgroundColor: '#F8FBFF', // Subtle bluish tint
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  cardIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F0F4FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.sm,
  },
  accountIdText: {
    flex: 1,
    fontSize: 15,
    color: '#0A1B3F',
  },
  activePill: {
    backgroundColor: '#E6EFFF',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
    paddingLeft: 46, // align with text, bypassing icon
  },
  dashedLine: {
    height: 1,
    borderWidth: 1,
    borderColor: '#E8ECEF',
    borderStyle: 'dashed',
    marginTop: 12,
    marginHorizontal: 10,
  },
  buttonContainer: {
    width: '100%',
    marginTop: theme.spacing.sm,
    paddingBottom: theme.spacing.xxl,
  }
});
