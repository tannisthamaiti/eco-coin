import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, FlatList, ActivityIndicator, TextInput, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../components/Text';
import { Button } from '../../../components/Button';
import { theme } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { useAllUsers, useProfileApplications, useUserDetails, useProcessProfileApplication } from '../../../hooks/useAdmin';
import type { AdminUserListItem, AdminProfileApplicationItem } from '../../../api/admin.api';

type TabType = 'ALL_USERS' | 'PENDING';

const formatDate = (dateString: string) => {
  const date = new Date(dateString);
  const formattedDate = date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const formattedTime = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', hour12: true });
  return `${formattedDate} • ${formattedTime}`;
};

export default function UsersScreen() {
  const [activeTab, setActiveTab] = useState<TabType>('ALL_USERS');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  
  // Selected user for details modal
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  // Simple debounce effect
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1); // Reset page on new search
    }, 500);
    return () => clearTimeout(timer);
  }, [search]);

  const allUsersQuery = useAllUsers(page, 10, debouncedSearch);
  const pendingQuery = useProfileApplications(page, 10, debouncedSearch);
  const userDetailsQuery = useUserDetails(selectedUserId);
  const processApplicationMutation = useProcessProfileApplication();

  const handleProcessApplication = (applicationId: string, status: 'APPROVED' | 'REJECTED') => {
    processApplicationMutation.mutate({ applicationId, status });
  };

  const renderUserCard = ({ item }: { item: AdminUserListItem }) => (
    <TouchableOpacity style={styles.card} onPress={() => setSelectedUserId(item.id)} activeOpacity={0.7}>
      
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={styles.avatarCircle}>
          <Ionicons name="person" size={20} color={theme.colors.primary} />
        </View>
        
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text variant="cardHeading" color="primaryDark">{item.name}</Text>
          <Text variant="small" color="textSecondary" style={{ marginTop: 2 }}>{item.phone}</Text>
          <Text variant="small" color="textSecondary" style={{ marginTop: 6 }}>
            Joined: {formatDate(item.createdAt)}
          </Text>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={[styles.statusBadge, { backgroundColor: item.status === 'ACTIVE' ? '#E6EFFF' : '#F3F4F6' }]}>
            <Text variant="small" color={item.status === 'ACTIVE' ? 'primary' : 'textSecondary'} weight="bold">{item.status}</Text>
          </View>
          <Ionicons name="chevron-forward" size={20} color={theme.colors.textSecondary} style={{ marginLeft: 8 }} />
        </View>
      </View>
    </TouchableOpacity>
  );

  const renderPendingCard = ({ item }: { item: AdminProfileApplicationItem }) => (
    <View style={styles.card}>
      {/* Header */}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 16 }}>
        <View style={styles.avatarCircle}>
          <Ionicons name="person" size={20} color={theme.colors.primary} />
        </View>
        <View style={{ flex: 1, paddingRight: 8 }}>
          <Text variant="cardHeading" color="primaryDark">{item.user.name}</Text>
          <Text variant="small" color="textSecondary" style={{ marginTop: 2 }}>{item.user.phone}</Text>
        </View>
        <View style={[styles.statusBadge, { backgroundColor: '#FFF5F0' }]}>
          <Text variant="small" color="warning" weight="bold">PENDING</Text>
        </View>
      </View>
      
      {/* Details Box */}
      <View style={styles.detailsBox}>
        <View style={styles.detailRow}>
          <View style={{ flex: 1 }}>
            <Text variant="small" color="textSecondary" style={{ marginBottom: 4 }}>Account ID</Text>
            <Text variant="subheading" weight="bold" color="primaryDark">{item.profile.accountId}</Text>
          </View>
          <TouchableOpacity>
            <Ionicons name="copy-outline" size={20} color={theme.colors.textSecondary} />
          </TouchableOpacity>
        </View>

        <View style={styles.detailRow}>
          <Text variant="small" color="textSecondary" style={{ marginBottom: 4 }}>Role</Text>
          <Text variant="small" color="textSecondary">{item.profile.role}</Text>
        </View>

        <View style={styles.detailRow}>
          <Text variant="small" color="textSecondary" style={{ marginBottom: 4 }}>Requested On</Text>
          <Text variant="small" color="textSecondary">{item.profile.submittedAt ? formatDate(item.profile.submittedAt) : 'N/A'}</Text>
        </View>

        <View style={styles.detailRowNoBorder}>
          <Text variant="small" color="textSecondary" style={{ marginBottom: 4 }}>Address</Text>
          <Text variant="small" color="textSecondary">
            {item.profile.address.village}, {item.profile.address.block}, {item.profile.address.district}, {item.profile.address.state} - {item.profile.address.pincode}
          </Text>
        </View>
      </View>

      {/* Action Row */}
      <View style={styles.actionRow}>
        <TouchableOpacity 
          style={[styles.rejectBtn, processApplicationMutation.isPending && { opacity: 0.5 }]} 
          onPress={() => handleProcessApplication(item.profile.accountId, 'REJECTED')}
          disabled={processApplicationMutation.isPending}
        >
          <Ionicons name="close" size={18} color={theme.colors.error} style={{ marginRight: 6 }} />
          <Text color="error" weight="bold">Reject</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.approveBtn, processApplicationMutation.isPending && { opacity: 0.5 }]}
          onPress={() => handleProcessApplication(item.profile.accountId, 'APPROVED')}
          disabled={processApplicationMutation.isPending}
        >
          <Ionicons name="checkmark" size={18} color="white" style={{ marginRight: 6 }} />
          <Text color="white" weight="bold">Approve</Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  const isLoading = activeTab === 'ALL_USERS' ? allUsersQuery.isLoading : pendingQuery.isLoading;
  const currentData = activeTab === 'ALL_USERS' ? allUsersQuery.data?.data : pendingQuery.data?.data;
  const currentMeta = activeTab === 'ALL_USERS' ? allUsersQuery.data?.meta : pendingQuery.data?.meta;

  return (
    <ProfileGate>
      <SafeAreaView style={styles.container}>
        <View style={styles.header}>
          <Text variant="heading" weight="bold">Users</Text>
          <Text variant="paragraph" color="textSecondary">
            Manage user profiles.
          </Text>
        </View>

        {/* Search Bar */}
        <View style={styles.searchContainer}>
          <Ionicons name="search-outline" size={20} color={theme.colors.textSecondary} />
          <TextInput 
            style={styles.searchInput}
            placeholder="Search by name, phone..."
            value={search}
            onChangeText={setSearch}
          />
        </View>

        {/* Custom Tabs */}
        <View style={styles.tabsContainer}>
          <TouchableOpacity 
            style={[styles.tab, activeTab === 'ALL_USERS' && styles.activeTab]}
            onPress={() => { setActiveTab('ALL_USERS'); setPage(1); }}
          >
            
            <Text 
              weight={activeTab === 'ALL_USERS' ? 'bold' : 'regular'} 
              color={activeTab === 'ALL_USERS' ? 'white' : 'textSecondary'}
            >
              All Users
            </Text>
            {allUsersQuery.data?.meta && (
              <View style={[styles.tabBadge, activeTab === 'ALL_USERS' ? styles.tabBadgeActivePill : styles.tabBadgeInactive]}>
                <Text variant="small" weight="bold" color={activeTab === 'ALL_USERS' ? 'primary' : 'textSecondary'}>
                  {allUsersQuery.data.meta.total}
                </Text>
              </View>
            )}
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.tab, activeTab === 'PENDING' && styles.activeTab]}
            onPress={() => { setActiveTab('PENDING'); setPage(1); }}
          >
            
            <Text 
              weight={activeTab === 'PENDING' ? 'bold' : 'regular'} 
              color={activeTab === 'PENDING' ? 'white' : 'textSecondary'}
            >
              Requests
            </Text>
            {pendingQuery.data?.meta && (
              <View style={[styles.tabBadge, activeTab === 'PENDING' ? styles.tabBadgeActivePill : styles.tabBadgeInactive]}>
                <Text variant="small" weight="bold" color={activeTab === 'PENDING' ? 'primary' : 'textSecondary'}>
                  {pendingQuery.data.meta.total}
                </Text>
              </View>
            )}
          </TouchableOpacity>
        </View>

        {/* Content */}
        {isLoading ? (
          <View style={styles.centerContainer}>
            <ActivityIndicator size="large" color={theme.colors.primary} />
          </View>
        ) : (
          <FlatList 
            data={currentData as any[]}
            keyExtractor={(item: any) => item.id || item.profile.accountId}
            contentContainerStyle={styles.listContent}
            renderItem={activeTab === 'ALL_USERS' ? renderUserCard as any : renderPendingCard as any}
            ListEmptyComponent={
              <View style={styles.centerContainer}>
                <Text color="textSecondary">No records found.</Text>
              </View>
            }
            ListFooterComponent={
              currentMeta && currentMeta.totalPages > 1 ? (
                <View style={styles.paginationRow}>
                  <TouchableOpacity 
                    disabled={page === 1}
                    onPress={() => setPage(p => p - 1)}
                    style={[styles.pageButton, page === 1 && { opacity: 0.5 }]}
                  >
                    <Text>Prev</Text>
                  </TouchableOpacity>
                  <Text color="textSecondary">Page {page} of {currentMeta.totalPages}</Text>
                  <TouchableOpacity 
                    disabled={page === currentMeta.totalPages}
                    onPress={() => setPage(p => p + 1)}
                    style={[styles.pageButton, page === currentMeta.totalPages && { opacity: 0.5 }]}
                  >
                    <Text>Next</Text>
                  </TouchableOpacity>
                </View>
              ) : null
            }
          />
        )}

        {/* User Details Modal (Bottom Drawer) */}
        <Modal
          visible={!!selectedUserId}
          animationType="slide"
          transparent={true}
          onRequestClose={() => setSelectedUserId(null)}
        >
          <View style={styles.modalOverlay}>
            <TouchableOpacity style={styles.modalBackdrop} onPress={() => setSelectedUserId(null)} activeOpacity={1} />
            <View style={styles.bottomDrawer}>
              <View style={styles.drawerHeader}>
                <Text variant="heading" weight="bold">User Profiles</Text>
                <TouchableOpacity onPress={() => setSelectedUserId(null)} style={styles.closeButton}>
                  <Ionicons name="close" size={24} color={theme.colors.text} />
                </TouchableOpacity>
              </View>

              {userDetailsQuery.isLoading ? (
                <View style={styles.centerContainer}>
                  <ActivityIndicator size="large" color={theme.colors.primary} />
                </View>
              ) : userDetailsQuery.error || !userDetailsQuery.data ? (
                <View style={styles.centerContainer}>
                  <Text color="error">Failed to load profiles</Text>
                </View>
              ) : (
                <FlatList
                  data={userDetailsQuery.data.profiles || []}
                  keyExtractor={(p) => p.accountId}
                  contentContainerStyle={{ padding: theme.spacing.lg }}
                  renderItem={({ item }) => (
                    <View style={styles.card}>
                      <Text variant="subheading" weight="bold">Account ID: {item.accountId}</Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                        <Text variant="small" color="textSecondary">Role: </Text>
                        <Text variant="small" color="primary" weight="bold">{item.role}</Text>
                        <Text variant="small" color="textSecondary" style={{ marginLeft: 16 }}>Status: </Text>
                        <Text variant="small" color={item.status === 'APPROVED' ? 'success' : 'warning'} weight="bold">{item.status}</Text>
                      </View>
                      <Text variant="small" color="textSecondary" style={{ marginTop: 8 }}>
                        {item.address.village}, {item.address.block}, {item.address.district}, {item.address.state} - {item.address.pincode}
                      </Text>
                    </View>
                  )}
                  ListEmptyComponent={
                    <Text color="textSecondary" style={{ textAlign: 'center', marginTop: 20 }}>
                      This user has no associated profiles.
                    </Text>
                  }
                />
              )}
            </View>
          </View>
        </Modal>

      </SafeAreaView>
    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FAFAFC',
  },
  header: {
    padding: theme.spacing.xl,
    paddingBottom: theme.spacing.md,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: theme.colors.surface,
    marginHorizontal: theme.spacing.xl,
    paddingHorizontal: theme.spacing.md,
    height: 48,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
    marginBottom: theme.spacing.md,
  },
  searchInput: {
    flex: 1,
    marginLeft: theme.spacing.sm,
    fontFamily: theme.typography.fontFamily.regular,
    fontSize: 16,
    color: theme.colors.text,
  },
  tabsContainer: {
    flexDirection: 'row',
    marginHorizontal: theme.spacing.xl,
    marginBottom: theme.spacing.md,
    gap: 8,
  },
  tab: {
    flex: 1,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.borderRadius.md,
    backgroundColor: '#F9FAFB',
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  activeTab: {
    backgroundColor: theme.colors.primary,
    borderColor: theme.colors.primary,
    shadowColor: theme.colors.primary,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
  },
  tabBadge: {
    marginLeft: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBadgeInactive: {
    backgroundColor: '#F3F4F6',
  },
  tabBadgeActive: {
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  tabBadgeActivePill: {
    backgroundColor: 'white',
  },
  centerContainer: {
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
    backgroundColor: theme.colors.white,
    padding: theme.spacing.lg,
    borderRadius: theme.borderRadius.lg,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  avatarCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#F0F4FF',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: theme.spacing.md,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  detailsBox: {
    backgroundColor: '#F9FAFB',
    padding: theme.spacing.md,
    borderRadius: theme.borderRadius.md,
    marginBottom: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
    paddingBottom: 12,
    marginBottom: 12,
  },
  detailRowNoBorder: {
    alignItems: 'flex-start',
  },
  actionRow: {
    flexDirection: 'row',
    gap: theme.spacing.md,
    marginTop: 8,
  },
  rejectBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: theme.borderRadius.full,
    borderWidth: 1,
    borderColor: theme.colors.error,
  },
  approveBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: theme.borderRadius.full,
    backgroundColor: theme.colors.primary,
  },
  paginationRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: theme.spacing.md,
    paddingBottom: theme.spacing.xxl,
  },
  pageButton: {
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: 8,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.full,
  },
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  modalBackdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
  },
  bottomDrawer: {
    backgroundColor: theme.colors.background,
    borderTopLeftRadius: theme.borderRadius.xl,
    borderTopRightRadius: theme.borderRadius.xl,
    height: '75%', // covers 75% of screen
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 20,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: theme.spacing.xl,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  closeButton: {
    padding: 4,
  }
});
