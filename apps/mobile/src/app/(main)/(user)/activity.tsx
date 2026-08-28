import React, { useState } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, TextInput, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../components/Text';
import { colors, theme } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { useMyParticipations } from '../../../hooks/useEvents';
import { getActivityTheme } from '../../../styles/activityTheme';

export default function ActivityScreen() {
  const router = useRouter();
  const [search, setSearch] = useState('');
  
  const { data: response, isLoading, isError } = useMyParticipations({ search });
  
  const participations = response?.data || [];
  const actTheme = getActivityTheme(participations[0]?.activityTypeIdentifier);

  return (
    <ProfileGate>
      <View style={styles.container}>
        {actTheme.backgroundImage && (
          <Image 
            source={actTheme.backgroundImage} 
            style={styles.bgImage} 
            resizeMode="cover"
          />
        )}
        <SafeAreaView style={styles.safeArea} edges={['top']}>
          <View style={styles.header}>
          <Text variant="heading" color="text">
            My Activities
          </Text>
        </View>

        <View style={styles.searchContainer}>
          <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search by event name..."
            placeholderTextColor={colors.textSecondary}
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch('')}>
              <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        {isLoading ? (
          <View style={styles.centerContent}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : isError ? (
          <View style={styles.centerContent}>
            <Text variant="paragraph" color="error">Failed to load your activities.</Text>
          </View>
        ) : (
          <FlatList
            data={participations}
            keyExtractor={item => item.participationId}
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => (
              <TouchableOpacity 
                style={styles.card}
                onPress={() => router.push(`/participations/${item.participationId}?typeIdentifier=${item.activityTypeIdentifier}`)}
              >
                <View style={styles.cardHeader}>
                  <View style={[styles.iconBox, { backgroundColor: actTheme.lightColor }]}>
                    <Ionicons name="leaf" size={28} color={actTheme.secondaryColor} />
                  </View>
                  <View style={{ flex: 1, justifyContent: 'center' }}>
                    <Text variant="cardHeading" style={styles.cardTitle} numberOfLines={1}>
                      {item.eventTitle}
                    </Text>
                    <View style={[styles.badge, { backgroundColor: actTheme.lightColor }]}>
                      <Text variant="small" style={[styles.badgeText, { color: actTheme.secondaryColor }]}>
                        {item.activityTypeIdentifier.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())}
                      </Text>
                    </View>
                  </View>
                  <Ionicons name="chevron-forward" size={20} color={actTheme.secondaryColor} />
                </View>
                <View style={styles.cardFooter}>
                  <Ionicons name="calendar-outline" size={28} color={actTheme.secondaryColor} style={styles.footerIcon} />
                  <View>
                    <Text variant="small" color="textSecondary" style={{ lineHeight: 16 }}>Joined on</Text>
                    <Text variant="small" color="textSecondary" style={{ lineHeight: 16, fontWeight: '500' }}>
                      {new Date(item.joinedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                    </Text>
                  </View>
                </View>
              </TouchableOpacity>
            )}
            ListEmptyComponent={
              <View style={styles.centerContent}>
                <Ionicons name="folder-open-outline" size={48} color={colors.textSecondary} style={{ marginBottom: theme.spacing.md }} />
                <Text variant="paragraph" color="textSecondary">No activities found.</Text>
              </View>
            }
          />
        )}
        </SafeAreaView>
      </View>
    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  safeArea: {
    flex: 1,
  },
  bgImage: {
    position: 'absolute',
    bottom: 0,
    width: '100%',
    height: '100%',
    opacity: 1,
  },
  header: {
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    marginHorizontal: theme.spacing.xl,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    height: 48,
    marginBottom: theme.spacing.md,
  },
  searchIcon: {
    marginRight: theme.spacing.sm,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: colors.text,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.xl,
  },
  listContent: {
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 3,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.lg,
  },
  cardTitle: {
    color: '#0F172A',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  badgeText: {
    fontWeight: '600',
    fontSize: 12,
  },
  iconBox: {
    width: 60,
    height: 60,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9', // light separator
    paddingTop: theme.spacing.md,
  },
  footerIcon: {
    marginRight: theme.spacing.sm,
  }
});
