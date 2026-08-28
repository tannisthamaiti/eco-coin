import React, { useState, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Modal, Pressable, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Text } from '../../../../components/Text';
import { Button } from '../../../../components/Button';
import { colors, theme } from '../../../../styles/theme';
import { useActivities } from '../../../../hooks/useActivities';
import { ActivityTypeDto, ActivityVersionDto } from '@repo/shared';

export default function ActivitiesScreen() {
  const router = useRouter();
  
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm);
    }, 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const { data: response, isLoading, isError } = useActivities(debouncedSearch);
  
  const [selectedActivity, setSelectedActivity] = useState<ActivityTypeDto | null>(null);
  const [selectedVersion, setSelectedVersion] = useState<ActivityVersionDto | null>(null);

  const openDrawer = (activity: ActivityTypeDto) => {
    setSelectedActivity(activity);
    if (activity.versions.length > 0) {
      setSelectedVersion(activity.versions[0]);
    } else {
      setSelectedVersion(null);
    }
  };

  const closeDrawer = () => {
    setSelectedActivity(null);
    setSelectedVersion(null);
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.push('/(main)/admin/dashboard')} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text variant="heading" color="text">
          Activity Templates
        </Text>
        <View style={{ width: 24 }} />
      </View>

      <Text variant="paragraph" color="textSecondary" style={styles.headerSubtitle}>
        Choose a template to view and manage its versions.
      </Text>

      <View style={styles.searchContainer}>
        <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search templates by name..."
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

      {isLoading ? (
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : isError ? (
        <View style={styles.centerContent}>
          <Ionicons name="alert-circle" size={48} color={colors.error} />
          <Text variant="paragraph" color="error" style={styles.errorText}>
            Failed to load activity templates.
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          {response?.data?.map((activity) => (
            <TouchableOpacity 
              key={activity.id} 
              style={styles.activityCard} 
              activeOpacity={0.8}
              onPress={() => openDrawer(activity)}
            >
              <View style={styles.cardHeader}>
                <View style={styles.iconBoxPrimary}>
                  <Ionicons name="leaf" size={24} color={colors.primary} />
                </View>
                <View style={styles.cardHeaderRight}>
                  <Text variant="cardHeading" color="primaryDark">
                    {activity.name}
                  </Text>
                  <Text variant="paragraph" color="textSecondary" style={styles.identifierText}>
                    {activity.typeIdentifier}
                  </Text>
                </View>
                <Ionicons name="chevron-down" size={24} color={colors.textSecondary} style={{ marginLeft: 'auto' }} />
              </View>
              
              <Text variant="paragraph" color="textSecondary" style={styles.activityDesc}>
                {activity.description}
              </Text>

              <View style={styles.versionCountBadge}>
                <Ionicons name="layers-outline" size={16} color={colors.textSecondary} />
                <Text variant="paragraph" color="textSecondary" style={styles.versionCountText}>
                  Available Versions
                </Text>
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{activity.versions.length}</Text>
                </View>
              </View>
            </TouchableOpacity>
          ))}
          
          {(!response?.data || response.data.length === 0) && (
            <View style={styles.centerContent}>
              <Ionicons name="folder-open" size={48} color={colors.textSecondary} />
              <Text variant="paragraph" color="textSecondary" style={styles.errorText}>
                No active activity templates found.
              </Text>
            </View>
          )}
        </ScrollView>
      )}

      {/* Bottom Drawer Modal */}
      <Modal
        visible={!!selectedActivity}
        transparent
        animationType="slide"
        onRequestClose={closeDrawer}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={closeDrawer} />
          
          <View style={styles.drawerContainer}>
            <View style={styles.drawerHandle} />
            
            <View style={styles.drawerHeader}>
              <View>
                <Text variant="heading" color="text">
                  {selectedActivity?.name}
                </Text>
                <Text variant="paragraph" color="textSecondary" style={{ marginTop: 2 }}>
                  Available Versions
                </Text>
              </View>
              <TouchableOpacity onPress={closeDrawer} style={styles.closeBtn}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.drawerScroll} showsVerticalScrollIndicator={false}>
              {selectedActivity?.versions.map((version) => {
                const isSelected = selectedVersion?.id === version.id;
                return (
                  <TouchableOpacity 
                    key={version.id}
                    style={[styles.versionSelectorCard, isSelected && styles.versionSelectorCardActive]}
                    activeOpacity={0.8}
                    onPress={() => setSelectedVersion(version)}
                  >
                    <View style={styles.versionSelectorHeader}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.sm }}>
                        <Text variant="cardHeading" color={isSelected ? 'primary' : 'text'}>
                          v{version.version}
                        </Text>
                        {/* Assuming the last one in the array is the latest, or just adding a tag for demo */}
                        {version.version === '0.1' && (
                          <View style={styles.latestBadge}>
                            <Text style={styles.latestBadgeText}>Latest</Text>
                          </View>
                        )}
                      </View>
                      {isSelected ? (
                        <Ionicons name="checkmark-circle" size={24} color={colors.primary} />
                      ) : (
                        <View style={styles.unselectedCircle} />
                      )}
                    </View>
                    <Text variant="paragraph" color="textSecondary" style={styles.versionDesc}>
                      Initial version to configure a new {selectedActivity.name.toLowerCase()} activity.
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.drawerFooter}>
              <Button 
                title="Use This Version" 
                onPress={() => {
                  closeDrawer();
                  if (selectedVersion && selectedActivity) {
                    router.push({ 
                      pathname: '/(main)/admin/activities/create', 
                      params: { 
                        activityId: selectedActivity.id,
                        versionId: selectedVersion.id 
                      } 
                    });
                  }
                }}
                style={styles.useVersionBtn}
              />
            </View>
          </View>
        </View>
      </Modal>

    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC', // Slightly grey background to match design
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.xs,
  },
  headerSubtitle: {
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: theme.spacing.lg,
    fontSize: 14,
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
  backBtn: {
    padding: theme.spacing.sm,
    marginLeft: -theme.spacing.sm,
    marginRight: theme.spacing.md,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.xl,
  },
  errorText: {
    marginTop: theme.spacing.md,
    textAlign: 'center',
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
  },
  
  /* Main Activity Card */
  activityCard: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    shadowColor: colors.text,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.03,
    shadowRadius: 10,
    elevation: 2,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
  },
  iconBoxPrimary: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: `${colors.primary}10`,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  cardHeaderRight: {
    justifyContent: 'center',
  },
  identifierText: {
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 2,
  },
  activityDesc: {
    fontSize: 14,
    lineHeight: 22,
    marginBottom: theme.spacing.lg,
  },
  versionCountBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: theme.spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  versionCountText: {
    marginLeft: theme.spacing.sm,
    fontSize: 14,
    fontWeight: '600',
    flex: 1,
  },
  badge: {
    backgroundColor: `${colors.primary}15`,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 12,
  },
  badgeText: {
    color: colors.primary,
    fontSize: 12,
    fontWeight: '700',
  },

  /* Drawer Styles */
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
  },
  drawerContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    minHeight: '65%',
    maxHeight: '90%',
    paddingBottom: theme.spacing.xxl,
  },
  drawerHandle: {
    width: 40,
    height: 4,
    backgroundColor: colors.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: theme.spacing.xl,
    paddingBottom: theme.spacing.lg,
  },
  closeBtn: {
    padding: theme.spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: 20,
  },
  drawerScroll: {
    paddingHorizontal: theme.spacing.xl,
  },
  
  /* Version Selector Card inside Drawer */
  versionSelectorCard: {
    backgroundColor: colors.surface,
    borderWidth: 2,
    borderColor: 'transparent',
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
  },
  versionSelectorCardActive: {
    backgroundColor: '#F0F9FF', // Light blue tint
    borderColor: colors.primary,
  },
  versionSelectorHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: theme.spacing.xs,
  },
  latestBadge: {
    backgroundColor: `${colors.primary}20`,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  latestBadgeText: {
    color: colors.primary,
    fontSize: 10,
    fontWeight: 'bold',
    textTransform: 'uppercase',
  },
  unselectedCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.border,
  },
  versionDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: theme.spacing.xs,
  },
  
  drawerFooter: {
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  useVersionBtn: {
    width: '100%',
    height: 56,
  },
});
