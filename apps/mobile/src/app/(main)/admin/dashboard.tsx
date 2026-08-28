import React from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Text } from '../../../components/Text';
import { colors, theme } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';

export default function AdminDashboardScreen() {
  const router = useRouter();

  return (
    <ProfileGate>
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <View>
            <Text variant="subheading" color="textSecondary" style={styles.greeting}>
              Admin Portal
            </Text>
            <Text variant="heading" color="text">
              Dashboard
            </Text>
          </View>
          <TouchableOpacity 
            style={styles.profileBtn}
            onPress={() => router.push('/(main)/(shared)/wallet')}
          >
            <Ionicons name="person-circle" size={40} color={colors.primary} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          <View style={styles.cardContainer}>
            
            {/* Manage Activities Card */}
            <TouchableOpacity 
              style={[styles.card, styles.activityCard]} 
              activeOpacity={0.8}
              onPress={() => router.push('/(main)/admin/activities')}
            >
              <View style={styles.cardHeader}>
                <View style={styles.iconBoxPrimary}>
                  <Ionicons name="leaf" size={28} color={colors.white} />
                </View>
                <Ionicons name="arrow-forward" size={24} color={colors.primary} />
              </View>
              <View style={styles.cardBody}>
                <Text variant="cardHeading" color="primaryDark">
                  Manage Activities
                </Text>
                <Text variant="paragraph" color="textSecondary" style={styles.cardDesc}>
                  Create and configure versioned events (e.g. Tree Plantation), set eligibility rules, and manage rewards.
                </Text>
              </View>
            </TouchableOpacity>

            {/* View Events Card */}
            <TouchableOpacity 
              style={[styles.card, styles.eventsCard]} 
              activeOpacity={0.8}
              onPress={() => router.push('/(main)/admin/events')}
            >
              <View style={styles.cardHeader}>
                <View style={styles.iconBoxEvents}>
                  <Ionicons name="calendar" size={28} color={colors.white} />
                </View>
                <Ionicons name="arrow-forward" size={24} color={colors.success} />
              </View>
              <View style={styles.cardBody}>
                <Text variant="cardHeading" color="success">
                  Active Events
                </Text>
                <Text variant="paragraph" color="textSecondary" style={styles.cardDesc}>
                  View, manage, and end currently active configured events.
                </Text>
              </View>
            </TouchableOpacity>

            {/* Manage Services Card (Dummy) */}
            <TouchableOpacity 
              style={[styles.card, styles.serviceCard]} 
              activeOpacity={0.8}
              onPress={() => router.push('/(main)/admin/services')}
            >
              <View style={styles.cardHeader}>
                <View style={styles.iconBoxSecondary}>
                  <Ionicons name="cube" size={28} color={colors.white} />
                </View>
                <Ionicons name="arrow-forward" size={24} color={colors.warning} />
              </View>
              <View style={styles.cardBody}>
                <Text variant="cardHeading" color="text">
                  Manage Services
                </Text>
                <Text variant="paragraph" color="textSecondary" style={styles.cardDesc}>
                  Configure platform services and third-party integrations. (Coming Soon)
                </Text>
              </View>
            </TouchableOpacity>

          </View>
        </ScrollView>
      </SafeAreaView>
    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  greeting: {
    marginBottom: 4,
    textTransform: 'uppercase',
    letterSpacing: 1,
    fontSize: 12,
  },
  profileBtn: {
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
    paddingTop: theme.spacing.md,
  },
  cardContainer: {
    gap: theme.spacing.lg,
  },
  card: {
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.xl,
    backgroundColor: colors.white,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.05,
    shadowRadius: 15,
    elevation: 4,
  },
  activityCard: {
    borderColor: `${colors.primary}30`,
    shadowColor: colors.primary,
    backgroundColor: '#F8FAFC',
  },
  eventsCard: {
    borderColor: `${colors.success}30`,
    shadowColor: colors.success,
    backgroundColor: '#F8FAFC',
  },
  serviceCard: {
    borderColor: `${colors.warning}30`,
    shadowColor: colors.warning,
    backgroundColor: '#FFFBEB',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: theme.spacing.lg,
  },
  iconBoxPrimary: {
    backgroundColor: colors.primary,
    width: 56,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  iconBoxEvents: {
    backgroundColor: colors.success,
    width: 56,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: colors.success,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  iconBoxSecondary: {
    backgroundColor: colors.warning,
    width: 56,
    height: 56,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: colors.warning,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  cardBody: {
    gap: theme.spacing.xs,
  },
  cardDesc: {
    lineHeight: 22,
    marginTop: 4,
  },
});
