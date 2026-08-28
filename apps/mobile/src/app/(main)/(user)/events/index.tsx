import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, TextInput, ImageBackground } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../components/Text';
import { colors, theme } from '../../../../styles/theme';
import { usePublicActiveEvents } from '../../../../hooks/useEvents';
import { ProfileGate } from '../../../../components/ProfileGate';

const ACTIVITY_BG_MAP: Record<string, any> = {
  TREE_PLANTATION: require('../../../../../assets/expo.icon/Assets/tree_plantation_card_bg.png'),
};

export default function UserEventsScreen() {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const { data: response, isLoading, isError } = usePublicActiveEvents(
    debouncedSearch ? { search: debouncedSearch } : undefined
  );
  const events = response?.data || [];

  return (
    <ProfileGate>
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <Text variant="heading" color="text">Explore Events</Text>
        </View>

        <View style={styles.searchContainer}>
          <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search active events..."
            placeholderTextColor={colors.textSecondary}
            value={searchTerm}
            onChangeText={setSearchTerm}
          />
          {searchTerm.length > 0 && (
            <TouchableOpacity onPress={() => setSearchTerm('')}>
              <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          )}
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {isLoading ? (
            <ActivityIndicator size="large" color={colors.primary} />
          ) : isError ? (
            <Text variant="paragraph" color="error">Failed to load events</Text>
          ) : events.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="calendar-outline" size={48} color={colors.textSecondary} />
              <Text variant="subheading" color="textSecondary" style={{ marginTop: theme.spacing.md }}>No events available.</Text>
            </View>
          ) : (
            events.map((event) => {
              const bgSource = ACTIVITY_BG_MAP[event.activityTypeIdentifier || ''];
              return (
                <TouchableOpacity 
                  key={event.id}
                  style={styles.eventCard}
                  onPress={() => router.push(`/(main)/(user)/events/${event.id}`)}
                >
                  {bgSource ? (
                    <ImageBackground source={bgSource} style={styles.cardImageBg} resizeMode="cover">
                      <View style={styles.overlay} />
                      <View style={styles.cardContent}>
                        <Text variant="subheading" color="white" numberOfLines={1}>{event.title}</Text>
                        <Text variant="small" color="white" numberOfLines={2} style={styles.cardDesc}>
                          {event.description}
                        </Text>
                      </View>
                    </ImageBackground>
                  ) : (
                    <View style={[styles.cardImageBg, { backgroundColor: colors.primary }]}>
                      <View style={styles.cardContent}>
                        <Text variant="subheading" color="white" numberOfLines={1}>{event.title}</Text>
                        <Text variant="small" color="white" numberOfLines={2} style={styles.cardDesc}>
                          {event.description}
                        </Text>
                      </View>
                    </View>
                  )}
                  <View style={styles.cardFooter}>
                    <View style={styles.dateMeta}>
                      <Ionicons name="time-outline" size={16} color={colors.textSecondary} />
                      <Text variant="small" color="textSecondary" style={{ marginLeft: 4 }}>
                        {new Date(event.startDate).toLocaleDateString()}
                      </Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </ScrollView>
      </SafeAreaView>
    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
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
  scrollContent: {
    padding: theme.spacing.xl,
    paddingTop: theme.spacing.sm,
    flexGrow: 1,
  },
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: 300,
  },
  eventCard: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  cardImageBg: {
    height: 120,
    justifyContent: 'flex-end',
  },
  overlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  cardContent: {
    padding: theme.spacing.md,
  },
  cardDesc: {
    marginTop: 4,
    opacity: 0.9,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: theme.spacing.md,
    backgroundColor: colors.white,
  },
  dateMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
