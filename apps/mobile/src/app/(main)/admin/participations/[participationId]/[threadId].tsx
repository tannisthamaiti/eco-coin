import React, { useCallback } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, Alert, Image, Modal, ScrollView, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../../components/Text';
import { colors, theme } from '../../../../../styles/theme';
import { TreePlantationVersion0_1 } from '@repo/shared';
import { useAdminSubmissions, useReviewActivityRound } from '../../../../../hooks/useEvents';
import { renderActivityRewardForm } from '../../../../../components/activities/FormRegistry';
import { DuplicateNotice } from '../../../../../components/DuplicateNotice';

export default function AdminReviewThreadScreen() {
  const router = useRouter();
  const { participationId, threadId } = useLocalSearchParams<{ participationId: string, threadId: string }>();
  
  const { data: response, isLoading, isError, refetch } = useAdminSubmissions(participationId);
  const { mutate: reviewRound, isPending: isReviewing } = useReviewActivityRound(participationId);

  useFocusEffect(
    useCallback(() => {
      refetch();
    }, [refetch])
  );

  const threads = response?.data?.threads || [];
  const event = response?.data?.event;
  const activityVersion = response?.data?.activityVersion;
  const typeIdentifier = activityVersion?.typeIdentifier || '';
  const version = activityVersion?.version || '';

  const thread = threads.find((t: any) => t.id === threadId);
  const history = thread?.history || [];

  const flatListRef = React.useRef<FlatList>(null);

  const hasApprovedSubmission = history.some((s: any) => s.status === 'APPROVED');
  
  const eventRewards = event?.creationData?.rewards || {};
  const rewardKeys = Object.keys(eventRewards);

  const [rewardModalVisible, setRewardModalVisible] = React.useState(false);
  const [activeSubmissionId, setActiveSubmissionId] = React.useState<string | null>(null);
  const [activePhotoUrl, setActivePhotoUrl] = React.useState<string | null>(null);
  const [imageViewerVisible, setImageViewerVisible] = React.useState(false);
  const [quantities, setQuantities] = React.useState<Record<string, number>>({});

  const handleReview = (submissionId: string, status: 'APPROVED' | 'REJECTED') => {
    if (status === 'APPROVED' && !hasApprovedSubmission) {
      const submission = history.find((s: any) => s.id === submissionId);
      setActiveSubmissionId(submissionId);
      setActivePhotoUrl(submission?.data?.photoUrl || null);
      
      const initialQuantities: Record<string, number> = {};
      rewardKeys.forEach(k => initialQuantities[k] = 0);
      setQuantities(initialQuantities);
      
      setRewardModalVisible(true);
      return;
    }

    Alert.alert(
      `Confirm ${status}`,
      `Are you sure you want to mark this round as ${status}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Confirm', 
          onPress: () => {
            reviewRound({
              threadId,
              submissionId,
              data: {
                status,
                verifierResponse: { note: `Admin reviewed and marked as ${status}` }
              }
            });
          }
        }
      ]
    );
  };

  const handleCreditCoins = () => {
    if (!activeSubmissionId) return;

    let totalCoins = 0;
    rewardKeys.forEach(k => {
      totalCoins += (quantities[k] || 0) * (eventRewards[k] || 0);
    });

    reviewRound({
      threadId,
      submissionId: activeSubmissionId,
      data: {
        status: 'APPROVED',
        verifierResponse: { 
          note: `Admin approved first round and credited ${totalCoins} coins.`,
          coinReward: totalCoins,
          breakdown: quantities
        }
      }
    }, {
      onSuccess: () => setRewardModalVisible(false)
    });
  };

  if (!thread && !isLoading) {
    return (
      <View style={styles.container}>
        <Text>Thread not found</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea} edges={['top']}>
        <View style={styles.header}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <View style={styles.headerIconBox}>
              <Ionicons name="leaf" size={20} color="#16A34A" />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="heading" color="text" numberOfLines={1} style={{ fontSize: 18 }}>
                Review {thread?.name || 'Thread'}
              </Text>
              <Text variant="small" color="textSecondary">
                {history.length} round{history.length !== 1 ? 's' : ''} submitted
              </Text>
            </View>
          </View>
        </View>

      {isLoading ? (
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : isError ? (
        <View style={styles.centerContent}>
          <Text variant="paragraph" color="error">Failed to load thread.</Text>
        </View>
      ) : (
        <FlatList
          ref={flatListRef}
          onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: false })}
          onLayout={() => flatListRef.current?.scrollToEnd({ animated: false })}
          data={history}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          renderItem={({ item, index }) => {
            const getBubbleColor = () => {
              if (item.status === 'APPROVED') return '#DCFCE7';
              if (item.status === 'REJECTED') return '#FEE2E2';
              return '#FEF9C3'; // PENDING
            };

            const timeString = new Date(item.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const dateString = new Date(item.submittedAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });

            let showDate = false;
            if (index === 0) {
              showDate = true;
            } else {
              const prevDateString = new Date(history[index - 1].submittedAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
              if (dateString !== prevDateString) {
                showDate = true;
              }
            }

            return (
              <View style={{ marginBottom: theme.spacing.lg }}>
                {/* Central date bubble */}
                {showDate && (
                  <View style={styles.systemBubble}>
                    <Text variant="small" color="textSecondary">{dateString}</Text>
                  </View>
                )}

                {/* User's Submission Bubble (Left side for admin since user sent it) */}
                <View style={styles.chatBubbleContainer}>
                  <View style={[styles.chatBubble, { backgroundColor: getBubbleColor() }]}>
                    {item.data?.photoUrl && (
                      <TouchableOpacity onPress={() => {
                        setActivePhotoUrl(item.data.photoUrl);
                        setImageViewerVisible(true);
                      }}>
                        <Image 
                          source={{ uri: item.data.photoUrl }} 
                          style={styles.chatImage} 
                          resizeMode="cover"
                        />
                      </TouchableOpacity>
                    )}
                    
                    <View style={styles.dataBox}>
                      {Object.entries(item.data).map(([k, v]) => {
                        if (k === 'photoUrl') return null;
                        return (
                          <Text key={k} variant="small" color="text" style={{ marginBottom: 2 }}>
                            <Text style={{ fontWeight: 'bold' }}>{k}: </Text>
                            {String(v)}
                          </Text>
                        );
                      })}
                    </View>
                    
                    {/* Similar photos already submitted. Advisory -- see
                        DuplicateNotice for why it is worded as an observation. */}
                    {item.data?.photoUrl && <DuplicateNotice roundId={item.id} />}

                    <View style={styles.bubbleFooter}>
                      <Text variant="small" style={{ fontSize: 10, color: 'rgba(0,0,0,0.5)' }}>{timeString}</Text>
                      {item.status === 'APPROVED' && <Ionicons name="checkmark-done" size={14} color="#166534" style={{ marginLeft: 4 }} />}
                      {item.status === 'PENDING' && <Ionicons name="time-outline" size={14} color="#854D0E" style={{ marginLeft: 4 }} />}
                      {item.status === 'REJECTED' && <Ionicons name="close-circle" size={14} color="#991B1B" style={{ marginLeft: 4 }} />}
                    </View>
                  </View>
                </View>

                {/* Admin Note Bubble (Right side for admin since they sent it) */}
                {item.verifierResponse?.note && (
                  <View style={styles.adminBubbleContainer}>
                    <View style={styles.adminBubble}>
                      <Text variant="small" color="text" style={{ fontWeight: 'bold', marginBottom: 2 }}>Me</Text>
                      <Text variant="paragraph" color="text">
                        {item.verifierResponse.note}
                      </Text>
                      <View style={styles.bubbleFooter}>
                        <Text variant="small" style={{ fontSize: 10, color: 'rgba(0,0,0,0.5)' }}>{timeString}</Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* Admin Action Buttons (if pending) */}
                {item.status === 'PENDING' && (
                  <View style={styles.actionRow}>
                    <TouchableOpacity 
                      style={[styles.actionBtn, styles.approveBtn, isReviewing && { opacity: 0.5 }]} 
                      onPress={() => handleReview(item.id, 'APPROVED')}
                      disabled={isReviewing}
                    >
                      <Ionicons name="checkmark-circle-outline" size={20} color="#16A34A" />
                      <Text variant="paragraph" style={{ color: '#16A34A', marginLeft: 6, fontWeight: '600' }}>Approve</Text>
                    </TouchableOpacity>

                    <TouchableOpacity 
                      style={[styles.actionBtn, styles.rejectBtn, isReviewing && { opacity: 0.5 }]} 
                      onPress={() => handleReview(item.id, 'REJECTED')}
                      disabled={isReviewing}
                    >
                      <Ionicons name="close-circle-outline" size={20} color="#DC2626" />
                      <Text variant="paragraph" style={{ color: '#DC2626', marginLeft: 6, fontWeight: '600' }}>Reject</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.centerContent}>
              <Ionicons name="folder-open-outline" size={48} color={colors.textSecondary} style={{ marginBottom: theme.spacing.md }} />
              <Text variant="paragraph" color="textSecondary">No submissions found in this group.</Text>
            </View>
          }
        />
      )}

      {/* Reward Modal for First Approval */}
      <Modal visible={rewardModalVisible} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text variant="heading" color="text">Credit Coins</Text>
            <TouchableOpacity onPress={() => setRewardModalVisible(false)}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.modalBody}>
            {renderActivityRewardForm(typeIdentifier, version, {
              photoUrl: activePhotoUrl,
              rewardKeys,
              eventRewards,
              quantities,
              setQuantities
            })}
          </ScrollView>
          <View style={styles.modalFooter}>
            <TouchableOpacity 
              style={[styles.submitBtn, { backgroundColor: '#16A34A' }, isReviewing && { opacity: 0.5 }]} 
              onPress={handleCreditCoins}
              disabled={isReviewing}
            >
              {isReviewing ? (
                <ActivityIndicator color={colors.white} />
              ) : (
                <Text variant="paragraph" color="white" style={{ fontWeight: '600' }}>
                  Credit {rewardKeys.reduce((acc, k) => acc + ((quantities[k] || 0) * (eventRewards[k] || 0)), 0)} coins
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>
      {/* Image Viewer Modal */}
      <Modal visible={imageViewerVisible} animationType="fade" transparent={true} onRequestClose={() => setImageViewerVisible(false)}>
        <View style={styles.imageViewerContainer}>
          <TouchableOpacity style={styles.imageViewerCloseBtn} onPress={() => setImageViewerVisible(false)}>
            <Ionicons name="close" size={30} color="#fff" />
          </TouchableOpacity>
          {activePhotoUrl && (
            <Image 
              source={{ uri: activePhotoUrl }} 
              style={styles.imageViewerImage} 
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>

      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  safeArea: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.spacing.xl, paddingTop: theme.spacing.lg, paddingBottom: theme.spacing.md, backgroundColor: 'transparent' },
  headerIconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F0FDF4', justifyContent: 'center', alignItems: 'center', marginRight: 12, marginLeft: 8 },
  backBtn: { padding: theme.spacing.sm, marginLeft: -theme.spacing.sm },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.xl },
  listContent: { paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.xxl, paddingTop: theme.spacing.md },
  systemBubble: { alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.05)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 16, marginBottom: theme.spacing.md },
  chatBubbleContainer: { alignItems: 'flex-start', marginBottom: theme.spacing.xs }, // Left side for user message
  chatBubble: { borderRadius: 12, borderTopLeftRadius: 4, padding: 8, paddingBottom: 4, maxWidth: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 1, elevation: 1 },
  chatImage: { width: 240, height: 160, borderRadius: 8, marginBottom: 6, backgroundColor: '#E2E8F0' },
  adminBubbleContainer: { alignItems: 'flex-end', marginTop: 4 }, // Right side for admin note
  adminBubble: { backgroundColor: '#DCFCE7', borderRadius: 12, borderTopRightRadius: 4, padding: 10, paddingBottom: 6, maxWidth: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 1, elevation: 1 },
  bubbleFooter: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 4 },
  dataBox: { marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: theme.spacing.md, marginTop: theme.spacing.sm },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: theme.borderRadius.md, borderWidth: 1 },
  approveBtn: { backgroundColor: '#F0FDF4', borderColor: '#16A34A' },
  rejectBtn: { backgroundColor: '#FEF2F2', borderColor: '#DC2626' },
  
  // Modal styles
  modalContainer: { flex: 1, backgroundColor: '#F8FAFC' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: theme.spacing.xl, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalBody: { flex: 1, padding: theme.spacing.xl },
  modalFooter: { padding: theme.spacing.xl, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border },
  submitBtn: { paddingVertical: 14, borderRadius: theme.borderRadius.md, justifyContent: 'center', alignItems: 'center' },
  
  // Image Viewer styles
  imageViewerContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' },
  imageViewerCloseBtn: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 10 },
  imageViewerImage: { width: '100%', height: '80%' },
});
