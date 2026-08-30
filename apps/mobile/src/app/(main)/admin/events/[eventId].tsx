import React, { useState, useEffect } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Modal, Pressable, TextInput, ImageBackground, FlatList } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useForm, Controller } from 'react-hook-form';
import { Text } from '../../../../components/Text';
import { Button } from '../../../../components/Button';
import { colors, theme } from '../../../../styles/theme';
import { useEventDetail, useDeleteEvent, useUpdateEvent, useInfiniteAllEventSubmissions } from '../../../../hooks/useEvents';
import { useActivities } from '../../../../hooks/useActivities';
import { getRewardModel } from '@repo/shared';
import { CURRENCY_NAME, formatCurrency } from '../../../../constants/currency';

const ACTIVITY_BG_MAP: Record<string, any> = {
  'TREE_PLANTATION': require('../../../../../assets/expo.icon/Assets/tree_plantation_card_bg.png'),
};

export default function EventDetailScreen() {
  const router = useRouter();
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  
  const { data: response, isLoading: isLoadingEvent, isError } = useEventDetail(eventId);
  const { mutateAsync: deleteEvent, isPending: isDeleting } = useDeleteEvent();
  const { mutateAsync: updateEvent, isPending: isUpdating } = useUpdateEvent(eventId);
  const { data: activitiesRes } = useActivities();

  const [activeTab, setActiveTab] = useState<'details' | 'submissions'>('details');
  const [search, setSearch] = useState('');
  
  const { data: submissionsData, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading: isLoadingSubmissions } = useInfiniteAllEventSubmissions(eventId, search);

  const [editSection, setEditSection] = useState<'rewards' | 'eligibility' | null>(null);
  
  const event = response?.data;
  const { control, handleSubmit, formState: { errors }, reset } = useForm();

  useEffect(() => {
    if (editSection === 'rewards' && event) {
      reset(event.creationData?.rewards || {});
    } else if (editSection === 'eligibility' && event) {
      reset(event.eligibilityRules?.eligibility || {});
    }
  }, [editSection, event, reset]);

  const activity = activitiesRes?.data?.find(a => a.versions.some(v => v.id === event?.activityVersionId));
  const version = activity?.versions.find(v => v.id === event?.activityVersionId);
  const schema = version?.creationSchema as any;
  const rewardsSchema = schema?.properties?.rewards;
  const eligibilitySchema = schema?.properties?.eligibility;

  /**
   * What this event actually gives, which is not the same for both activities.
   *
   * A tree earns a TOKEN and no money. This card was rendering
   * creationData.rewards whatever the activity was, so a tree drive showed
   * "oak 1, neem 1" -- figures with no unit, left over from when species set a
   * price -- and the editor behind it offered Rainbow Currency amounts. It
   * described the wrong thing in the wrong unit.
   */
  const rewardModel = getRewardModel((activity as any)?.typeIdentifier);
  const maxTokens = Number(event?.creationData?.maxTokensPerProfile) || 1;

  const handleDelete = async () => {
    try {
      await deleteEvent(eventId);
      alert('Event successfully ended.');
      router.back();
    } catch (err) {
      alert('Failed to end event.');
    }
  };

  const onUpdate = async (formData: any) => {
    if (!event) return;
    try {
      if (editSection === 'rewards') {
        await updateEvent({
          creationData: { ...event.creationData, rewards: formData }
        });
      } else if (editSection === 'eligibility') {
        await updateEvent({
          eligibilityRules: { ...event.eligibilityRules, eligibility: formData }
        });
      }
      setEditSection(null);
    } catch (error) {
      alert('Failed to update event details.');
    }
  };

  const renderEditField = (key: string, fieldSchema: any) => {
    const isArray = fieldSchema.type === 'array';
    const isNumber = fieldSchema.type === 'number';

    return (
      <View key={key} style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>
          {fieldSchema.title || key} {fieldSchema.required ? '*' : ''}
        </Text>
        {fieldSchema.description && (
          <Text variant="paragraph" color="textSecondary" style={styles.fieldDesc}>
            {fieldSchema.description}
          </Text>
        )}
        <Controller
          control={control}
          name={key}
          defaultValue={fieldSchema.default || (isArray ? '' : '')}
          rules={{ 
            required: isArray ? false : (fieldSchema.required ? 'Required' : false),
            min: fieldSchema.minimum ? { value: fieldSchema.minimum, message: `Min ${fieldSchema.minimum}` } : undefined,
            pattern: fieldSchema.pattern ? { value: new RegExp(fieldSchema.pattern), message: `Invalid format` } : undefined
          }}
          render={({ field: { onChange, onBlur, value } }) => (
            <TextInput
              style={[styles.input, errors?.[key] && styles.inputError]}
              onBlur={onBlur}
              onChangeText={(text) => {
                if (isArray) {
                  onChange(text.split(',').map(s => s.trim()));
                } else if (isNumber) {
                  onChange(Number(text));
                } else {
                  onChange(text);
                }
              }}
              value={isArray && Array.isArray(value) ? value.join(', ') : String(value || '')}
              keyboardType={isNumber ? 'numeric' : 'default'}
              placeholder={isArray ? 'Comma separated' : `Enter ${fieldSchema.title || key}`}
              placeholderTextColor={colors.textSecondary}
            />
          )}
        />
        {errors?.[key] && (
          <Text variant="paragraph" color="error" style={styles.errorText}>
            {(errors as any)[key].message}
          </Text>
        )}
      </View>
    );
  };

  if (isLoadingEvent) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContent]} edges={['top']}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (isError || !event) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.push('/(main)/admin/events')} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
        <View style={styles.centerContent}>
          <Text variant="paragraph" color="error">Event not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const activeSchema = editSection === 'rewards' ? rewardsSchema : editSection === 'eligibility' ? eligibilitySchema : null;

  const renderSubmissions = () => {
    const allSubmissions = submissionsData?.pages.flatMap(page => page.data) || [];

    const getThreadIcon = (name: string) => {
      const lower = name.toLowerCase();
      if (lower.includes('mango')) return '🥭';
      if (lower.includes('neem')) return '🌳';
      if (lower.includes('palm')) return '🌴';
      if (lower.includes('pine') || lower.includes('heritage')) return '🌲';
      if (lower.includes('bougainvillea') || lower.includes('flower')) return '🌺';
      return '🌱';
    };

    const getThreadColor = (name: string) => {
      const lower = name.toLowerCase();
      if (lower.includes('mango')) return '#FEF3C7';
      if (lower.includes('neem')) return '#DCFCE7';
      if (lower.includes('bougainvillea')) return '#F3E8FF';
      if (lower.includes('heritage')) return '#FFEDD5';
      if (lower.includes('palm')) return '#E0F2FE';
      return '#FEF9C3';
    };

    return (
      <View style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
        <View style={styles.searchContainer}>
          <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search group name or user..."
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
        
        {isLoadingSubmissions ? (
          <View style={styles.centerContent}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <FlatList
            data={allSubmissions}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ paddingBottom: 100 }}
            onEndReached={() => {
              if (hasNextPage && !isFetchingNextPage) {
                fetchNextPage();
              }
            }}
            onEndReachedThreshold={0.5}
            ListFooterComponent={isFetchingNextPage ? <ActivityIndicator style={{ margin: 20 }} /> : null}
            renderItem={({ item }) => {
              const lastMessage = item.history.length > 0 ? item.history[item.history.length - 1] : null;
              
              const getLastMessageTime = () => {
                if (!lastMessage) return '';
                const date = new Date(lastMessage.submittedAt);
                const now = new Date();
                
                if (date.toDateString() === now.toDateString()) {
                  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                }
                
                const yesterday = new Date(now);
                yesterday.setDate(yesterday.getDate() - 1);
                if (date.toDateString() === yesterday.toDateString()) {
                  return 'Yesterday';
                }
                
                return date.toLocaleDateString([], { day: 'numeric', month: 'short' });
              };
              
              const pendingCount = item.history.filter((h: any) => h.status === 'PENDING').length;
              // If last message is PENDING, we know user sent it and admin hasn't reviewed
              const needsAttention = pendingCount > 0;

              return (
                <TouchableOpacity 
                  style={[styles.chatListItem, needsAttention && { backgroundColor: '#F0FDF4' }]}
                  onPress={() => router.push(`/admin/participations/${item.participationId}/${item.id}`)}
                >
                  <View style={[styles.avatar, { backgroundColor: getThreadColor(item.name) }]}>
                    <Text style={{ fontSize: 24 }}>{getThreadIcon(item.name)}</Text>
                  </View>

                  <View style={styles.chatContent}>
                    <View style={styles.chatHeaderRow}>
                      <Text variant="paragraph" color="text" numberOfLines={1} style={styles.chatTitle}>
                        {item.name}
                      </Text>
                      <Text style={styles.timeText}>
                        {getLastMessageTime()}
                      </Text>
                    </View>
                    
                    <View style={styles.chatPreviewRow}>
                      <Text variant="small" color="textSecondary" numberOfLines={1} style={{ flex: 1, marginRight: 8, color: needsAttention ? '#15803D' : colors.textSecondary, fontWeight: needsAttention ? '500' : '400' }}>
                        {item.user?.name ? `${item.user.name}: ` : ''}
                        {lastMessage ? 
                          `${lastMessage.status === 'APPROVED' ? 'Round approved' : lastMessage.status === 'REJECTED' ? 'Needs revision' : 'Submitted new round'}` 
                          : "No rounds submitted yet"}
                      </Text>
                      
                      {needsAttention ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{pendingCount}</Text>
                        </View>
                      ) : lastMessage?.status === 'APPROVED' ? (
                        <Ionicons name="checkmark-done" size={16} color="#16A34A" />
                      ) : null}
                    </View>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <View style={styles.centerContent}>
                <Ionicons name="folder-open-outline" size={48} color={colors.textSecondary} style={{ marginBottom: theme.spacing.md }} />
                <Text variant="paragraph" color="textSecondary">No submissions found.</Text>
              </View>
            }
          />
        )}
      </View>
    );
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.push('/(main)/admin/events')} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text variant="heading" color="text">Event Details</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.tabContainer}>
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'details' && styles.activeTab]}
          onPress={() => setActiveTab('details')}
        >
          <Text style={[styles.tabText, activeTab === 'details' && styles.activeTabText]}>Details</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'submissions' && styles.activeTab]}
          onPress={() => setActiveTab('submissions')}
        >
          <Text style={[styles.tabText, activeTab === 'submissions' && styles.activeTabText]}>Submissions</Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'submissions' ? renderSubmissions() : (
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        
        {/* HERO CARD */}
        {ACTIVITY_BG_MAP[activity?.typeIdentifier || ''] ? (
          <ImageBackground 
            source={ACTIVITY_BG_MAP[activity?.typeIdentifier || '']}
            style={styles.heroCard}
            resizeMode="cover"
          >
            <View style={styles.heroContent}>
              <View style={styles.heroBadge}>
                <Ionicons name="leaf" size={12} color="#166534" />
                <Text variant="small" color="text" style={{ color: '#166534', marginLeft: 4, fontWeight: '600' }}>
                  {activity?.name || 'Activity Template'}
                </Text>
              </View>
              <Text variant="heading" color="primaryDark" style={styles.heroTitle} numberOfLines={2}>{event.title}</Text>
            </View>
          </ImageBackground>
        ) : (
          <View style={styles.heroCard}>
            <LinearGradient 
              colors={['#E6F7EF', '#F3FAFF']} 
              style={StyleSheet.absoluteFill} 
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
            />
            <View style={styles.heroContent}>
              <View style={styles.heroBadge}>
                <Ionicons name="leaf" size={12} color="#166534" />
                <Text variant="small" color="text" style={{ color: '#166534', marginLeft: 4, fontWeight: '600' }}>
                  {activity?.name || 'Activity Template'}
                </Text>
              </View>
              <Text variant="heading" color="primaryDark" style={styles.heroTitle} numberOfLines={2}>{event.title}</Text>
            </View>
          </View>
        )}

        {/* ABOUT EVENT CARD */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionCardHeader}>
            <View style={styles.iconCircle}>
              <Ionicons name="information" size={20} color={colors.white} />
            </View>
            <Text variant="cardHeading" color="primaryDark">About the Event</Text>
          </View>
          <Text variant="paragraph" color="textSecondary" style={styles.sectionCardBody}>
            {event.description}
          </Text>
        </View>

        {/* SCHEDULE CARD */}
        <View style={styles.sectionCard}>
          <View style={styles.sectionCardHeader}>
            <View style={styles.iconCircle}>
              <Ionicons name="calendar" size={20} color={colors.white} />
            </View>
            <Text variant="cardHeading" color="primaryDark">Schedule</Text>
          </View>
          <View style={styles.greyBox}>
            <View style={styles.scheduleRow}>
              <View style={styles.scheduleIconBox}>
                <Ionicons name="play" size={14} color={colors.primary} />
              </View>
              <View>
                <Text variant="small" color="textSecondary">Starts</Text>
                <Text variant="paragraph" color="text" style={{ fontWeight: '500' }}>{new Date(event.startDate).toLocaleString()}</Text>
              </View>
            </View>
            <View style={styles.scheduleDivider} />
            <View style={styles.scheduleRow}>
              <View style={styles.scheduleIconBox}>
                <Ionicons name="infinite" size={14} color={colors.primary} />
              </View>
              <View>
                <Text variant="small" color="textSecondary">Ends</Text>
                <Text variant="paragraph" color="text" style={{ fontWeight: '500' }}>{event.endDate ? new Date(event.endDate).toLocaleString() : 'Ongoing'}</Text>
              </View>
            </View>
          </View>
        </View>

        {/* REWARDS CARD -- says what this activity gives, in its own unit. */}
        <TouchableOpacity
          style={styles.sectionCard}
          activeOpacity={rewardModel.currency && rewardsSchema ? 0.8 : 1}
          onPress={() => rewardModel.currency && rewardsSchema && setEditSection('rewards')}
        >
          <View style={styles.sectionCardHeader}>
            <View style={styles.iconCircle}>
              <Ionicons name={rewardModel.currency ? 'trophy' : 'leaf'} size={20} color={colors.white} />
            </View>
            <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text variant="cardHeading" color="primaryDark">
                {rewardModel.currency ? 'Rewards Configuration' : 'What participants earn'}
              </Text>
              {/* No pencil where there is nothing to edit. A pencil that does
                  nothing reads as a broken screen. */}
              {rewardModel.currency && rewardsSchema && (
                <Ionicons name="pencil" size={18} color={colors.primary} />
              )}
            </View>
          </View>

          <View style={styles.greyBox}>
            {rewardModel.tokens ? (
              // TOKENS. Stated as a rule rather than a table of numbers,
              // because there is only one number and it is always 1.
              <>
                <View style={styles.filledFormRow}>
                  <Text variant="paragraph" color="textSecondary" style={{ flexShrink: 1, marginRight: 16 }}>
                    Reward
                  </Text>
                  <Text variant="paragraph" color="text" style={{ fontWeight: '600', textAlign: 'right' }}>
                    1 tree = 1 token
                  </Text>
                </View>
                <View style={[styles.filledFormRow, { borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: theme.spacing.sm, marginTop: theme.spacing.sm }]}>
                  <Text variant="paragraph" color="textSecondary" style={{ flexShrink: 1, marginRight: 16 }}>
                    Maximum per household
                  </Text>
                  <Text variant="paragraph" color="text" style={{ fontWeight: '600', textAlign: 'right' }}>
                    {maxTokens} {maxTokens === 1 ? 'tree' : 'trees'}
                  </Text>
                </View>
                <Text variant="small" color="textSecondary" style={{ marginTop: theme.spacing.sm }}>
                  Tokens are not {CURRENCY_NAME}. A token must be kept alive with photographs; it
                  lapses without one and cannot be spent.
                </Text>
              </>
            ) : (
              // CURRENCY. Each amount labelled with its unit, so no figure on
              // this screen is ever a bare number.
              event.creationData?.rewards &&
              Object.entries(event.creationData.rewards).map(([k, v], index) => (
                <View key={k} style={[styles.filledFormRow, index > 0 && { borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: theme.spacing.sm, marginTop: theme.spacing.sm }]}>
                  <Text variant="paragraph" color="textSecondary" style={{ flexShrink: 1, marginRight: 16 }} numberOfLines={2}>
                    {rewardsSchema?.properties?.[k]?.title || k}
                  </Text>
                  <Text variant="paragraph" color="text" style={{ fontWeight: '600', flexShrink: 1, textAlign: 'right' }} numberOfLines={1} ellipsizeMode="tail">
                    {Array.isArray(v) ? v.join(', ') : formatCurrency(String(v ?? ''))}
                  </Text>
                </View>
              ))
            )}
          </View>
        </TouchableOpacity>

        {/* ELIGIBILITY CARD */}
        <TouchableOpacity 
          style={styles.sectionCard} 
          activeOpacity={0.8}
          onPress={() => eligibilitySchema && setEditSection('eligibility')}
        >
          <View style={styles.sectionCardHeader}>
            <View style={styles.iconCircle}>
              <Ionicons name="shield-checkmark" size={20} color={colors.white} />
            </View>
            <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text variant="cardHeading" color="primaryDark">Eligibility Rules</Text>
              <Ionicons name="pencil" size={18} color={colors.primary} />
            </View>
          </View>
          <View style={styles.greyBox}>
            {event.eligibilityRules?.eligibility && Object.entries(event.eligibilityRules.eligibility).map(([k, v], index) => (
              <View key={k} style={[styles.filledFormRow, index > 0 && { borderTopWidth: 1, borderTopColor: '#E2E8F0', paddingTop: theme.spacing.sm, marginTop: theme.spacing.sm }]}>
                <Text variant="paragraph" color="textSecondary" style={{ flexShrink: 1, marginRight: 16 }} numberOfLines={1} ellipsizeMode="tail">
                  {eligibilitySchema?.properties?.[k]?.title || k}
                </Text>
                <Text variant="paragraph" color="text" style={{ fontWeight: '600', flexShrink: 1, textAlign: 'right' }} numberOfLines={1} ellipsizeMode="tail">
                  {Array.isArray(v) ? v.join(', ') : String(v ?? '')}
                </Text>
              </View>
            ))}
          </View>
        </TouchableOpacity>

        <Button 
          title="End Event (Delete)" 
          onPress={handleDelete}
          style={styles.deleteBtn}
          isLoading={isDeleting}
        />
      </ScrollView>
      )}

      {/* EDIT DRAWER */}
      <Modal
        visible={!!editSection}
        transparent
        animationType="slide"
        onRequestClose={() => setEditSection(null)}
      >
        <View style={styles.modalOverlay}>
          <Pressable style={styles.modalBackdrop} onPress={() => setEditSection(null)} />
          <View style={styles.drawerContainer}>
            <View style={styles.drawerHandle} />
            <View style={styles.drawerHeader}>
              <Text variant="heading" color="text">
                Edit {editSection === 'rewards' ? 'Rewards' : 'Eligibility'}
              </Text>
              <TouchableOpacity onPress={() => setEditSection(null)} style={styles.closeBtn}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.drawerScroll} contentContainerStyle={{ paddingBottom: theme.spacing.xxl }}>
              {activeSchema && Object.entries(activeSchema.properties || {}).map(([key, fieldSchema]) => {
                const isRequired = (activeSchema.required || []).includes(key);
                return renderEditField(key, { ...(fieldSchema as any), required: isRequired });
              })}
            </ScrollView>
            <View style={styles.drawerFooter}>
              <Button 
                title="Save Changes" 
                onPress={handleSubmit(onUpdate)}
                isLoading={isUpdating}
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
    backgroundColor: '#F8FAFC',
  },
  centerContent: {
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    backgroundColor: 'transparent',
  },
  backBtn: {
    padding: theme.spacing.sm,
    marginLeft: -theme.spacing.sm,
  },
  tabContainer: {
    flexDirection: 'row',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    marginBottom: theme.spacing.md,
  },
  tab: {
    flex: 1,
    paddingVertical: theme.spacing.md,
    alignItems: 'center',
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  activeTab: {
    borderBottomColor: colors.primaryDark,
  },
  tabText: {
    fontSize: 16,
    color: colors.textSecondary,
    fontWeight: '500',
  },
  activeTabText: {
    color: colors.primaryDark,
    fontWeight: 'bold',
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  
  // HERO CARD
  heroCard: {
    backgroundColor: '#F3FAFF',
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.xl,
    marginBottom: theme.spacing.lg,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#E2F0FD',
    minHeight: 180,
  },
  heroContent: {
    position: 'relative',
    zIndex: 1,
    width: '75%',
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#D1FAE5', // very light green
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    marginBottom: theme.spacing.lg,
  },
  heroTitle: {
    fontSize: 26,
    lineHeight: 32,
    marginBottom: theme.spacing.xl,
  },

  // SECTION CARDS
  sectionCard: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.xl,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.03,
    shadowRadius: 8,
    elevation: 2,
  },
  sectionCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: theme.spacing.md,
    gap: theme.spacing.sm,
  },
  iconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sectionCardBody: {
    lineHeight: 22,
  },
  greyBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  scheduleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
  },
  scheduleIconBox: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: '#EBF4FF',
    justifyContent: 'center',
    alignItems: 'center',
  },
  scheduleDivider: {
    height: 1,
    backgroundColor: '#E2E8F0',
    marginVertical: theme.spacing.md,
    marginLeft: 48,
  },
  filledFormRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    width: '100%',
    overflow: 'hidden',
  },

  deleteBtn: {
    backgroundColor: colors.error,
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.xl,
  },
  
  // Drawer Styles
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  drawerContainer: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
    minHeight: '50%',
  },
  drawerHandle: {
    width: 40,
    height: 4,
    backgroundColor: colors.border,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: theme.spacing.md,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.lg,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  closeBtn: {
    padding: 4,
  },
  drawerScroll: {
    padding: theme.spacing.xl,
  },
  drawerFooter: {
    padding: theme.spacing.xl,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.white,
  },
  
  // Form Field Styles
  fieldContainer: {
    marginBottom: theme.spacing.lg,
  },
  fieldLabel: {
    fontSize: 14,
    marginBottom: theme.spacing.xs,
  },
  fieldDesc: {
    fontSize: 12,
    marginBottom: theme.spacing.sm,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.white,
  },
  inputError: {
    borderColor: colors.error,
  },
  errorText: {
    fontSize: 12,
    marginTop: 4,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    marginHorizontal: theme.spacing.xl,
    marginBottom: theme.spacing.md,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    borderColor: colors.border,
    height: 48,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    color: colors.text,
  },
  chatListItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.spacing.xl, paddingVertical: 14, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  avatar: { width: 50, height: 50, borderRadius: 25, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  chatContent: { flex: 1, justifyContent: 'center' },
  chatHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  chatTitle: { fontWeight: '600', fontSize: 16, flex: 1 },
  timeText: { fontSize: 12, color: '#16A34A', fontWeight: '500' },
  chatPreviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  badge: { backgroundColor: '#16A34A', minWidth: 20, height: 20, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 },
  badgeText: { color: colors.white, fontSize: 10, fontWeight: 'bold' },
});
