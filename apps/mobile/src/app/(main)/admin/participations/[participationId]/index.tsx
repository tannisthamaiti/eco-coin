import React, { useState } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../../components/Text';
import { colors, theme } from '../../../../../styles/theme';
import { useAdminSubmissions } from '../../../../../hooks/useEvents';

export default function AdminParticipationThreadListScreen() {
  const router = useRouter();
  const { participationId } = useLocalSearchParams<{ participationId: string }>();
  
  const { data: response, isLoading, isError } = useAdminSubmissions(participationId);
  const threads = response?.data?.threads || [];
  const user = response?.data?.user;
  
  const [profileVisible, setProfileVisible] = useState(false);

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text variant="heading" color="text" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
          User's Groups
        </Text>
        <TouchableOpacity onPress={() => setProfileVisible(true)} style={{ width: 24 }}>
          <Ionicons name="person-circle-outline" size={26} color={colors.text} />
        </TouchableOpacity>
      </View>
      
      {/* Profile Modal */}
      <Modal visible={profileVisible} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text variant="heading" color="text">Participant Info</Text>
              <TouchableOpacity onPress={() => setProfileVisible(false)}>
                <Ionicons name="close" size={24} color={colors.text} />
              </TouchableOpacity>
            </View>
            <View style={{ marginTop: 16 }}>
              {user ? (
                <>
                  <View style={styles.infoRow}>
                    <Ionicons name="person" size={20} color={colors.textSecondary} />
                    <Text variant="paragraph" color="text" style={{ marginLeft: 8 }}>{user.name}</Text>
                  </View>
                  {user.phone && (
                    <View style={styles.infoRow}>
                      <Ionicons name="call" size={20} color={colors.textSecondary} />
                      <Text variant="paragraph" color="text" style={{ marginLeft: 8 }}>{user.phone}</Text>
                    </View>
                  )}
                  {user.email && (
                    <View style={styles.infoRow}>
                      <Ionicons name="mail" size={20} color={colors.textSecondary} />
                      <Text variant="paragraph" color="text" style={{ marginLeft: 8 }}>{user.email}</Text>
                    </View>
                  )}
                </>
              ) : (
                <Text variant="paragraph" color="textSecondary">Loading user info...</Text>
              )}
            </View>
          </View>
        </View>
      </Modal>

      {isLoading ? (
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : isError ? (
        <View style={styles.centerContent}>
          <Text variant="paragraph" color="error">Failed to load groups.</Text>
        </View>
      ) : (
        <FlatList
          data={threads}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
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
            
            const pendingCount = item.history.filter((h: any) => h.status === 'PENDING').length;

            return (
              <TouchableOpacity 
                style={styles.chatListItem}
                onPress={() => router.push(`/admin/participations/${participationId}/${item.id}`)}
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
                    <Text variant="small" color="textSecondary" numberOfLines={1} style={{ flex: 1, marginRight: 8 }}>
                      {lastMessage ? 
                        `User: ${lastMessage.status === 'APPROVED' ? 'Round approved' : lastMessage.status === 'REJECTED' ? 'Needs revision' : 'Submitted new round'}` 
                        : "No rounds submitted yet"}
                    </Text>
                    
                    {pendingCount > 0 ? (
                      <View style={styles.badge}>
                        <Text style={styles.badgeText}>{pendingCount}</Text>
                      </View>
                    ) : lastMessage?.status === 'APPROVED' ? (
                      <Ionicons name="checkmark-done" size={16} color="#16A34A" />
                    ) : null}
                  </View>
                  
                  <Text style={styles.createdText}>
                    Created on {new Date(item.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          }}
          ListEmptyComponent={
            <View style={styles.centerContent}>
              <Ionicons name="folder-open-outline" size={48} color={colors.textSecondary} style={{ marginBottom: theme.spacing.md }} />
              <Text variant="paragraph" color="textSecondary">No groups found for this user.</Text>
            </View>
          }
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.spacing.xl, paddingTop: theme.spacing.lg, paddingBottom: theme.spacing.md },
  backBtn: { padding: theme.spacing.sm, marginLeft: -theme.spacing.sm },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.xl },
  listContent: { paddingBottom: 100 },
  chatListItem: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.spacing.xl, paddingVertical: 14, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  avatar: { width: 50, height: 50, borderRadius: 25, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  chatContent: { flex: 1, justifyContent: 'center' },
  chatHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  chatTitle: { fontWeight: '600', fontSize: 16, flex: 1 },
  timeText: { fontSize: 12, color: '#16A34A', fontWeight: '500' },
  chatPreviewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 2 },
  badge: { backgroundColor: '#16A34A', minWidth: 20, height: 20, borderRadius: 10, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 6 },
  badgeText: { color: colors.white, fontSize: 10, fontWeight: 'bold' },
  createdText: { fontSize: 11, color: '#94A3B8' },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'center', alignItems: 'center' },
  modalContent: { width: '80%', backgroundColor: colors.white, borderRadius: theme.borderRadius.lg, padding: theme.spacing.lg },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colors.border, paddingBottom: 12 },
  infoRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 }
});
