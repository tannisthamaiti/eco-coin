import React, { useState } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, Alert, TextInput, ImageBackground, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../../components/Text';
import { colors, theme } from '../../../../../styles/theme';
import { getActivityTheme } from '../../../../../styles/activityTheme';
import { useMySubmissions, useCreateSubmissionThread } from '../../../../../hooks/useEvents';

export default function ParticipationThreadListScreen() {
  const router = useRouter();
  const { participationId, typeIdentifier } = useLocalSearchParams<{ participationId: string, typeIdentifier: string }>();
  
  const actTheme = getActivityTheme(typeIdentifier);
  
  const { data: response, isLoading, isError } = useMySubmissions(participationId);
  const { mutate: createThread, isPending: isCreating } = useCreateSubmissionThread(participationId);

  const [newThreadName, setNewThreadName] = useState('');
  const [isCreatingMode, setIsCreatingMode] = useState(false);

  const threads = response?.data || [];

  const handleCreate = () => {
    if (!newThreadName.trim()) {
      Alert.alert('Error', 'Please enter a name for your submission group');
      return;
    }
    
    // Check if name already exists in this participation
    if (threads.some(t => t.name.toLowerCase() === newThreadName.trim().toLowerCase())) {
      Alert.alert('Error', 'A submission group with this name already exists.');
      return;
    }

    createThread(newThreadName.trim(), {
      onSuccess: () => {
        setNewThreadName('');
        setIsCreatingMode(false);
      },
      onError: (err: any) => {
        Alert.alert('Error', err?.message || 'Failed to create group');
      }
    });
  };

  return (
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
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text variant="heading" color="text" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
          Submission Groups
        </Text>
        <View style={{ width: 24 }} />
      </View>

      {isCreatingMode && (
        <View style={styles.createBox}>
          <Text variant="subheading" color="text" style={{ marginBottom: 8 }}>Create New Group</Text>
          <Text variant="small" color="textSecondary" style={{ marginBottom: 12 }}>Group Name</Text>
          <View style={styles.inputContainer}>
            <TextInput
              style={styles.input}
              value={newThreadName}
              onChangeText={setNewThreadName}
              placeholder="e.g. My First Mango Tree"
              placeholderTextColor={colors.textSecondary}
            />
            <Ionicons name="leaf" size={18} color={actTheme.secondaryColor} style={{position: 'absolute', right: 12, top: 12}}/>
          </View>
          <TouchableOpacity 
            style={[styles.button, { backgroundColor: actTheme.primaryColor }, isCreating && styles.buttonDisabled]} 
            onPress={handleCreate}
            disabled={isCreating}
          >
            {isCreating ? (
              <ActivityIndicator color={colors.white} />
            ) : (
              <Text variant="paragraph" color="white" style={{ fontWeight: '600' }}>Create Group</Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity 
            style={[styles.button, { backgroundColor: 'transparent', marginTop: 8 }]} 
            onPress={() => {
              setIsCreatingMode(false);
              setNewThreadName('');
            }}
            disabled={isCreating}
          >
            <Text variant="paragraph" color="textSecondary" style={{ fontWeight: '600' }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      )}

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
              if (lower.includes('mango')) return '#FEF3C7'; // Amber/Yellow
              if (lower.includes('neem')) return '#DCFCE7'; // Green
              if (lower.includes('bougainvillea')) return '#F3E8FF'; // Purple
              if (lower.includes('heritage')) return '#FFEDD5'; // Orange
              if (lower.includes('palm')) return '#E0F2FE'; // Blue
              return '#FEF9C3'; // Yellow
            };
            
            const pendingCount = item.history.filter((h: any) => h.status === 'PENDING').length;

            return (
              <TouchableOpacity 
                style={styles.chatListItem}
                onPress={() => router.push(`/participations/${participationId}/${item.id}?typeIdentifier=${typeIdentifier}`)}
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
                        `You: ${lastMessage.status === 'APPROVED' ? 'Approved by admin' : lastMessage.status === 'REJECTED' ? 'Needs revision' : 'Submission sent for review'}` 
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
              <Ionicons name="leaf-outline" size={48} color={colors.textSecondary} style={{ marginBottom: theme.spacing.md }} />
              <Text variant="paragraph" color="textSecondary">No submission groups yet.</Text>
              <Text variant="small" color="textSecondary" style={{ textAlign: 'center', marginTop: 8 }}>
                Tap the + icon above to create your first group!
              </Text>
            </View>
          }
        />
      )}

      {!isCreatingMode && (
        <TouchableOpacity 
          style={[styles.fab, { backgroundColor: actTheme.primaryColor }]}
          onPress={() => setIsCreatingMode(true)}
          activeOpacity={0.8}
        >
          <Ionicons name="add" size={32} color={colors.white} />
        </TouchableOpacity>
      )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  safeArea: { flex: 1 },
  bgImage: { position: 'absolute', bottom: 0, width: '100%', height: '100%', opacity: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: theme.spacing.xl, paddingTop: theme.spacing.lg, paddingBottom: theme.spacing.md },
  backBtn: { padding: theme.spacing.sm, marginLeft: -theme.spacing.sm },
  createBox: { marginHorizontal: theme.spacing.xl, marginBottom: theme.spacing.md, padding: theme.spacing.lg, backgroundColor: colors.white, borderRadius: theme.borderRadius.lg, borderWidth: 1, borderColor: colors.border, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.1, shadowRadius: 12, elevation: 5 },
  inputContainer: { position: 'relative', marginBottom: 16 },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: theme.borderRadius.md, padding: 12, fontSize: 16, color: colors.text },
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
  button: { paddingVertical: 14, borderRadius: theme.borderRadius.md, alignItems: 'center' },
  buttonDisabled: { opacity: 0.6 },
  fab: { position: 'absolute', bottom: 32, right: 24, width: 64, height: 64, borderRadius: 32, justifyContent: 'center', alignItems: 'center', elevation: 4, shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.25, shadowRadius: 3.84, zIndex: 10 }
});
