import React, { useState } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, Modal, ScrollView, TextInput, Alert, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import DateTimePicker from '@react-native-community/datetimepicker';
import { Text } from '../../../components/Text';
import { theme, colors } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { Input } from '../../../components/Input';
import { Button } from '../../../components/Button';
import { useUserProfiles } from '../../../hooks/useUser';
import { useProfileStore } from '../../../store/profileStore';
import { usePolls, useVoteMechanisms, useCreatePoll, useActivatePoll } from '../../../hooks/useVotes';
import { useRouter } from 'expo-router';

export default function VoteScreen() {
  const router = useRouter();
  
  // User context
  const { data } = useUserProfiles();
  const { activeProfileId } = useProfileStore();
  const profiles = data?.profiles || [];
  const selectedProfile = activeProfileId 
    ? profiles.find((p: any) => p.accountId === activeProfileId) || profiles[0]
    : profiles[0];
  const isAdmin = selectedProfile?.role === 'ADMIN';

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const [activeSearch, setActiveSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  
  // Modals state
  const [isFilterModalVisible, setIsFilterModalVisible] = useState(false);
  const [isCreateModalVisible, setIsCreateModalVisible] = useState(false);

  // Create Poll state
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newCalcType, setNewCalcType] = useState('');
  const [newEndTime, setNewEndTime] = useState<Date | undefined>(undefined);
  const [pickerMode, setPickerMode] = useState<'date' | 'time' | 'datetime' | null>(null);
  const [newChoices, setNewChoices] = useState<string[]>(['', '']);

  // Data queries
  const { 
    data: pollsData, 
    isLoading, 
    isError, 
    fetchNextPage, 
    hasNextPage, 
    isFetchingNextPage,
    refetch
  } = usePolls({
    search: activeSearch,
    status: statusFilter.length > 0 ? statusFilter.join(',') : undefined,
    startDate: startDate || undefined,
    endDate: endDate || undefined,
    profileId: activeProfileId
  });

  const { data: mechanisms } = useVoteMechanisms();
  const { mutate: createPoll, isPending: isCreating } = useCreatePoll();
  const { mutate: activatePoll, isPending: isActivating } = useActivatePoll();

  const allPolls = pollsData?.pages.flatMap((page: any) => page.data) || [];

  const handleSearch = () => {
    setActiveSearch(searchQuery);
  };

  const applyFilters = () => {
    setIsFilterModalVisible(false);
    refetch();
  };

  const clearFilters = () => {
    setStatusFilter([]);
    setStartDate('');
    setEndDate('');
    setActiveSearch('');
    setSearchQuery('');
    setIsFilterModalVisible(false);
  };

  const toggleStatusFilter = (status: string) => {
    if (statusFilter.includes(status)) {
      setStatusFilter(statusFilter.filter(s => s !== status));
    } else {
      setStatusFilter([...statusFilter, status]);
    }
  };

  const handleCreatePoll = () => {
    const validChoices = newChoices.filter(c => c.trim().length > 0);
    if (!newTitle.trim() || !newCalcType || validChoices.length < 2) {
      Alert.alert("Validation Error", "Please fill in all required fields and provide at least 2 choices.");
      return;
    }

    createPoll({
      title: newTitle.trim(),
      description: newDescription.trim() || undefined,
      calculationType: newCalcType,
      endTime: newEndTime ? newEndTime.toISOString() : undefined,
      choices: validChoices,
    }, {
      onSuccess: () => {
        setIsCreateModalVisible(false);
        setNewTitle('');
        setNewDescription('');
        setNewCalcType('');
        setNewEndTime(undefined);
        setNewChoices(['', '']);
      },
      onError: (err: any) => {
        Alert.alert("Error", err.response?.data?.message || "Failed to create poll");
      }
    });
  };

  const renderPollItem = ({ item }: { item: any }) => {
    const isClosed = item.status === 'COMPLETED' || item.status === 'COUNTING';
    
    return (
      <TouchableOpacity 
        style={styles.pollCard}
        onPress={() => router.push(`/(main)/(shared)/votes/${item.id}` as any)}
      >
        <View style={styles.pollHeader}>
          <Text variant="paragraph" weight="bold" style={{ flex: 1 }}>{item.title}</Text>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(item.status) }]}>
            <Text variant="small" style={{ color: '#fff', fontSize: 10 }}>{item.status}</Text>
          </View>
        </View>
        
        {item.description ? (
          <Text variant="small" color="textSecondary" style={{ marginTop: 4, marginBottom: 8 }} numberOfLines={2}>
            {item.description}
          </Text>
        ) : <View style={{ height: 8 }} />}

        <View style={styles.pollFooter}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <Text variant="small" color="textSecondary">
              {item.choices?.length || 0} Options • {item.calculationType}
            </Text>
            {isAdmin && item.status === 'DRAFT' && (
              <TouchableOpacity 
                style={styles.activateBtn}
                onPress={() => {
                  Alert.alert(
                    "Activate Poll",
                    "Are you sure you want to activate this poll? Users will be able to start voting immediately.",
                    [
                      { text: "Cancel", style: "cancel" },
                      { text: "Activate", style: "default", onPress: () => activatePoll(item.id) }
                    ]
                  );
                }}
                disabled={isActivating}
              >
                <Ionicons name="play" size={12} color={colors.primary} style={{ marginRight: 4 }} />
                <Text variant="small" color="primary" weight="bold">Activate Poll</Text>
              </TouchableOpacity>
            )}
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.textSecondary} />
        </View>
      </TouchableOpacity>
    );
  };

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'DRAFT': return colors.textSecondary;
      case 'ACTIVE': return colors.primary;
      case 'COUNTING': return '#F59E0B';
      case 'COMPLETED': return '#10B981';
      default: return colors.primary;
    }
  };

  const allowedStatuses = isAdmin 
    ? ['DRAFT', 'ACTIVE', 'COUNTING', 'COMPLETED'] 
    : ['ACTIVE', 'COUNTING', 'COMPLETED'];

  return (
    <ProfileGate>
      <SafeAreaView style={styles.container} edges={['top']}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text variant="heading">Vote</Text>
            <Text variant="small" color="textSecondary">
              {isAdmin ? "Create and manage polls" : "Exercise your voting power on active polls"}
            </Text>
          </View>
          {isAdmin && (
            <TouchableOpacity style={styles.createBtn} onPress={() => setIsCreateModalVisible(true)}>
              <Ionicons name="add" size={24} color="#fff" />
            </TouchableOpacity>
          )}
        </View>

        {/* Search & Filter Bar */}
        <View style={styles.searchContainer}>
          <View style={styles.searchInputWrapper}>
            <Ionicons name="search" size={20} color={colors.textSecondary} style={styles.searchIcon} />
            <TextInput
              style={styles.searchInput}
              placeholder="Search by poll name"
              value={searchQuery}
              onChangeText={setSearchQuery}
              onSubmitEditing={handleSearch}
              returnKeyType="search"
            />
          </View>
          <TouchableOpacity 
            style={[styles.filterBtn, (statusFilter.length > 0 || startDate) && styles.filterBtnActive]} 
            onPress={() => setIsFilterModalVisible(true)}
          >
            <Ionicons name="options-outline" size={24} color={(statusFilter.length > 0 || startDate) ? '#fff' : colors.text} />
          </TouchableOpacity>
        </View>

        {/* Polls List */}
        {isLoading ? (
          <View style={styles.centerContent}>
            <ActivityIndicator size="large" color={colors.primary} />
          </View>
        ) : (
          <FlatList
            data={allPolls}
            keyExtractor={item => item.id}
            renderItem={renderPollItem}
            contentContainerStyle={styles.listContent}
            onEndReached={() => {
              if (hasNextPage && !isFetchingNextPage) fetchNextPage();
            }}
            onEndReachedThreshold={0.5}
            ListEmptyComponent={
              <View style={styles.centerContent}>
                <Text variant="paragraph" color="textSecondary">No polls found.</Text>
              </View>
            }
            ListFooterComponent={
              isFetchingNextPage ? <ActivityIndicator size="small" color={colors.primary} style={{ padding: 16 }} /> : null
            }
          />
        )}
      </SafeAreaView>

      {/* Filter Modal */}
      <Modal visible={isFilterModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text variant="heading" style={{ marginBottom: 16 }}>Filters</Text>
            
            <Text variant="paragraph" weight="bold" style={{ marginBottom: 8 }}>Status</Text>
            <View style={styles.chipRow}>
              {allowedStatuses.map(status => (
                <TouchableOpacity 
                  key={status}
                  style={[styles.chip, statusFilter.includes(status) && styles.chipActive]}
                  onPress={() => toggleStatusFilter(status)}
                >
                  <Text variant="small" style={{ color: statusFilter.includes(status) ? '#fff' : colors.text }}>
                    {status}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>

            <Text variant="paragraph" weight="bold" style={{ marginTop: 16, marginBottom: 8 }}>Date Range</Text>
            <Input 
              label="Start Date (YYYY-MM-DD)" 
              value={startDate} 
              onChangeText={setStartDate} 
              placeholder="e.g. 2026-08-01" 
            />
            <Input 
              label="End Date (YYYY-MM-DD)" 
              value={endDate} 
              onChangeText={setEndDate} 
              placeholder="e.g. 2026-08-31" 
            />

            <View style={styles.modalActions}>
              <Button title="Clear" variant="outline" onPress={clearFilters} style={{ flex: 1, marginRight: 8 }} />
              <Button title="Apply Filters" onPress={applyFilters} style={{ flex: 1, marginLeft: 8 }} />
            </View>
          </View>
        </View>
      </Modal>

      {/* Create Poll Modal */}
      <Modal visible={isCreateModalVisible} transparent animationType="slide">
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxHeight: '90%' }]}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <Text variant="heading">Create Poll</Text>
              <TouchableOpacity onPress={() => setIsCreateModalVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            
            <ScrollView showsVerticalScrollIndicator={false}>
              <Input 
                label="Poll Title" 
                value={newTitle} 
                onChangeText={setNewTitle} 
                placeholder="e.g. Construction Approval" 
              />
              
              <Text variant="cardInfo" weight="medium" color="text" style={{ marginBottom: 4 }}>
                Description (Optional)
              </Text>
              <TextInput 
                style={styles.textArea}
                value={newDescription}
                onChangeText={setNewDescription}
                placeholder="Details about the poll..."
                placeholderTextColor={theme.colors.textSecondary}
                multiline
                numberOfLines={4}
                textAlignVertical="top"
              />
              
              <Text variant="paragraph" weight="bold" style={{ marginTop: 12, marginBottom: 8 }}>Mechanism</Text>
              <View style={styles.chipRow}>
                {mechanisms?.map((mech: any) => (
                  <TouchableOpacity 
                    key={mech.id}
                    style={[styles.chip, newCalcType === mech.id && styles.chipActive]}
                    onPress={() => setNewCalcType(mech.id)}
                  >
                    <Text variant="small" style={{ color: newCalcType === mech.id ? '#fff' : colors.text }}>
                      {mech.name}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text variant="paragraph" weight="bold" style={{ marginTop: 16, marginBottom: 8 }}>End Time (Optional)</Text>
              <TouchableOpacity 
                style={styles.datePickerBtn}
                onPress={() => setPickerMode(Platform.OS === 'ios' ? 'datetime' : 'date')}
              >
                <Ionicons name="calendar-outline" size={20} color={colors.textSecondary} style={{ marginRight: 8 }} />
                <Text variant="paragraph" color={newEndTime ? 'text' : 'textSecondary'}>
                  {newEndTime ? newEndTime.toLocaleString() : "Select end time (Leave empty for manual)"}
                </Text>
                {newEndTime && (
                  <TouchableOpacity 
                    style={{ marginLeft: 'auto', padding: 4 }}
                    onPress={() => setNewEndTime(undefined)}
                  >
                    <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>

              {pickerMode && (
                <DateTimePicker
                  value={newEndTime || new Date()}
                  mode={pickerMode}
                  display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                  onChange={(event, selectedDate) => {
                    if (event.type === 'dismissed') {
                      setPickerMode(null);
                      return;
                    }
                    
                    if (selectedDate) setNewEndTime(selectedDate);

                    if (Platform.OS === 'android') {
                      if (pickerMode === 'date') {
                        // After date is picked on Android, show the time picker
                        setPickerMode('time');
                      } else {
                        // After time is picked on Android, close entirely
                        setPickerMode(null);
                      }
                    }
                  }}
                  minimumDate={new Date()}
                />
              )}

              <Text variant="paragraph" weight="bold" style={{ marginTop: 16, marginBottom: 8 }}>Choices</Text>
              {newChoices.map((choice, index) => (
                <View key={index} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Input 
                      placeholder={`Choice ${index + 1}`} 
                      value={choice}
                      onChangeText={(val) => {
                        const updated = [...newChoices];
                        updated[index] = val;
                        setNewChoices(updated);
                      }}
                      style={{ marginBottom: 0 }}
                    />
                  </View>
                  {newChoices.length > 2 && (
                    <TouchableOpacity 
                      style={{ padding: 12 }} 
                      onPress={() => {
                        const updated = newChoices.filter((_, i) => i !== index);
                        setNewChoices(updated);
                      }}
                    >
                      <Ionicons name="trash-outline" size={20} color={colors.error} />
                    </TouchableOpacity>
                  )}
                </View>
              ))}
              
              <TouchableOpacity 
                style={styles.addChoiceBtn}
                onPress={() => setNewChoices([...newChoices, ''])}
              >
                <Ionicons name="add" size={16} color={colors.primary} />
                <Text variant="small" color="primary" style={{ marginLeft: 4 }}>Add Choice</Text>
              </TouchableOpacity>
              
              <View style={{ height: 40 }} />
            </ScrollView>

            <View style={styles.modalActions}>
              <Button 
                title={isCreating ? "Creating..." : "Create Poll"} 
                onPress={handleCreatePoll} 
                disabled={isCreating}
                style={{ width: '100%' }} 
              />
            </View>
          </View>
        </View>
      </Modal>

    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  createBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
  },
  searchContainer: {
    flexDirection: 'row',
    paddingHorizontal: theme.spacing.lg,
    marginBottom: theme.spacing.md,
    gap: 12,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  searchIcon: {
    marginRight: 8,
  },
  searchInput: {
    flex: 1,
    height: 44,
    color: colors.text,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.border,
    justifyContent: 'center',
    alignItems: 'center',
  },
  filterBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  listContent: {
    paddingHorizontal: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  pollCard: {
    backgroundColor: theme.colors.surface,
    borderRadius: 16,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  pollHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    marginLeft: 8,
  },
  pollFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingTop: 40,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.background,
  },
  chipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  modalActions: {
    flexDirection: 'row',
    marginTop: 24,
  },
  addChoiceBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginTop: 8,
    padding: 8,
  },
  textArea: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.background,
    padding: theme.spacing.md,
    minHeight: 100,
    fontFamily: theme.typography.variants.paragraph.fontFamily,
    fontSize: theme.typography.variants.paragraph.fontSize,
    color: theme.colors.text,
  },
  datePickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.sm,
    backgroundColor: theme.colors.background,
    paddingHorizontal: theme.spacing.md,
    height: 56,
  },
  activateBtn: {
    marginLeft: 12,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#e0f2fe',
    borderWidth: 1,
    borderColor: theme.colors.primary,
  }
});
