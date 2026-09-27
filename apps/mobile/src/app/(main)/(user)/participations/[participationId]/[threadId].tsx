import React from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, Alert, Image, Modal, ScrollView, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../../components/Text';
import { colors, theme } from '../../../../../styles/theme';
import { getActivityTheme } from '../../../../../styles/activityTheme';
import { useMySubmissions, useSubmitActivityRound } from '../../../../../hooks/useEvents';
import { renderActivitySubmissionForm } from '../../../../../components/activities/FormRegistry';
import { REVIEW_REASON_LABELS, REVIEW_REASON_FOR_HOUSEHOLD, type ReviewReason } from '@repo/shared';
import { uploadSubmissionPhoto } from '../../../../../utils/upload';
import { uploadSubmissionVideo } from '../../../../../utils/upload-video';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';

export default function ParticipationThreadScreen() {
  const router = useRouter();
  const { participationId, threadId, typeIdentifier: paramTypeIdentifier } =
    useLocalSearchParams<{ participationId: string, threadId: string, typeIdentifier: string }>();
  
  
  const [isModalVisible, setIsModalVisible] = React.useState(false);
  const [activePhotoUrl, setActivePhotoUrl] = React.useState<string | null>(null);
  const [imageViewerVisible, setImageViewerVisible] = React.useState(false);
  const [formData, setFormData] = React.useState<Record<string, any>>({});
  // How far the evidence has uploaded, or null when nothing is uploading.
  // The round is only sent after the upload, so isSubmitting alone left the
  // Submit button live for the whole upload: a second tap started a second
  // upload of the same video, and a phone doing two at once finished neither.
  const [uploading, setUploading] = React.useState<number | null>(null);
  const KEEP_AWAKE = 'submission-upload';
  
  const flatListRef = React.useRef<FlatList>(null);
  
  const { data: response, isLoading, isError, refetch } = useMySubmissions(participationId);
  const { mutate: submitRound, isPending: isSubmitting } = useSubmitActivityRound(participationId, threadId);

  useFocusEffect(
    React.useCallback(() => {
      refetch();
    }, [refetch])
  );

  const threads = response?.data || [];

  // The activity comes from the server now. It used to come from a navigation
  // parameter, which is undefined on any route that does not pass it -- the
  // form then failed to render, the payload went out empty, and the household
  // got a 400 with nothing they could do about it. The parameter is still
  // honoured as a fallback so a deep link that supplies it still works.
  const typeIdentifier = response?.activity?.typeIdentifier ?? paramTypeIdentifier;
  const version = response?.activity?.version ?? '0.1';
  const actTheme = getActivityTheme(typeIdentifier);
  const thread = threads.find(t => t.id === threadId);
  const history = thread?.history || [];

  const handleNewSubmission = async () => {
    // One upload at a time, however many times Submit is pressed.
    if (uploading !== null || isSubmitting) return;

    // Basic required field validation based on the custom form
    // Trees are a 30-second video now, with no photo.
    if (typeIdentifier === 'TREE_PLANTATION') {
      if (!formData.videoUri || !formData.latitude || !formData.longitude) {
        Alert.alert("Missing Fields", "Please record the 30-second video and fetch your location.");
        return;
      }
    }

    // Checked here too, not just server-side: without it the upload runs, the
    // request goes out and the student gets a 400 they cannot act on. No
    // location asked for -- a website registration has none.
    if (typeIdentifier === 'GREEN_OLYMPIAD') {
      if (!formData.photoUrl) {
        Alert.alert("Missing proof", "Please add a screenshot of your registration confirmation.");
        return;
      }
    }

    // Waste disposal pays straight away when its checks pass, so both the photo
    // and the place it was taken are needed before anything is uploaded.
    if (typeIdentifier === 'WASTE_DISPOSAL') {
      if (!formData.photoUrl || typeof formData.latitude !== 'number' || typeof formData.longitude !== 'number') {
        Alert.alert("Missing Fields", "Please take or choose the photo and wait for your location.");
        return;
      }
    }

    try {
      setUploading(0);
      // A 30-second video over a rural connection takes minutes. The screen
      // locking mid-upload suspends the app and the upload dies with it.
      await activateKeepAwakeAsync(KEEP_AWAKE);
      let finalFormData = { ...formData };

      // If photoBase64 exists, upload it straight to Supabase Storage
      if (finalFormData.photoBase64) {
        const cloudUrl = await uploadSubmissionPhoto(finalFormData.photoBase64);
        finalFormData.photoUrl = cloudUrl; // Save the secure URL to the DB
      }

      // Don't send the massive base64 string to the DB
      delete finalFormData.photoBase64;

      // The optional 30-second video goes up from the file on disk, and only
      // its URL travels with the round.
      if (finalFormData.videoUri) {
        finalFormData.videoUrl = await uploadSubmissionVideo(finalFormData.videoUri, setUploading);
      }
      delete finalFormData.videoUri;

      submitRound(finalFormData, {
        onSuccess: (res: any) => {
          setIsModalVisible(false);
          setFormData({});

          // An activity approved by its published rule answers in the same
          // request. Said out loud, because a silent screen after an instant
          // payment reads as "nothing happened".
          const verdict = res?.data?.verification;
          if (verdict?.decision === 'approved') {
            Alert.alert('Verified', verdict.message);
          } else if (verdict?.decision === 'pending') {
            Alert.alert('Sent for checking', verdict.message);
          } else if (verdict?.decision === 'checking') {
            Alert.alert('Checking', verdict.message);
          }
        }
      });
    } catch (error: any) {
      Alert.alert("Upload Failed", error.message || "Failed to upload image.");
    } finally {
      setUploading(null);
      deactivateKeepAwake(KEEP_AWAKE);
    }
  };

  if (!thread && !isLoading) {
    return (
      <SafeAreaView style={styles.container}>
        <Text>Thread not found</Text>
      </SafeAreaView>
    );
  }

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
          <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
              <Ionicons name="arrow-back" size={24} color={colors.text} />
            </TouchableOpacity>
            <View style={styles.headerIconBox}>
              <Ionicons name="leaf" size={20} color={actTheme.secondaryColor} />
            </View>
            <View style={{ flex: 1 }}>
              <Text variant="heading" color="text" numberOfLines={1} style={{ fontSize: 18 }}>
                {thread?.name || 'Thread'}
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
          inverted={false}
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

                {/* User's Submission Bubble */}
                <View style={styles.chatBubbleContainer}>
                  <View style={[styles.chatBubble, { backgroundColor: getBubbleColor() }]}>
                    {/* Render Image if photoUrl exists */}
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
                    
                    {/* The 30-second video, opened in the phone's own player so
                        this screen needs no video module. */}
                    {item.data?.videoUrl && (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(item.data.videoUrl)}
                        accessibilityLabel="Play the 30-second video"
                        style={{
                          height: 140, borderRadius: 12, marginBottom: 8,
                          backgroundColor: '#1F2937', alignItems: 'center', justifyContent: 'center', gap: 6,
                        }}
                      >
                        <Ionicons name="play-circle" size={44} color={colors.white} />
                        <Text variant="small" style={{ color: colors.white, fontWeight: '600' }}>
                          {item.data.videoSource === 'uploaded' ? 'Video from the phone, first 30 seconds' : '30-second video'}
                        </Text>
                      </TouchableOpacity>
                    )}

                    {/* Render text details */}
                    <View style={styles.dataBox}>
                      {Object.entries(item.data).map(([k, v]) => {
                        // Already shown above, or kept for the officer and the audit trail.
                        if (['photoUrl', 'videoUrl', 'videoSource', 'photoSource', 'photoTakenAt', 'originalVideoUrl', 'videoPrepared'].includes(k)) return null;
                        return (
                          <Text key={k} variant="small" color="text" style={{ marginBottom: 2 }}>
                            <Text style={{ fontWeight: 'bold' }}>{k}: </Text>
                            {String(v)}
                          </Text>
                        );
                      })}
                    </View>
                    
                    <View style={styles.bubbleFooter}>
                      <Text variant="small" style={{ fontSize: 10, color: 'rgba(0,0,0,0.5)' }}>{timeString}</Text>
                      {item.status === 'APPROVED' && <Ionicons name="checkmark-done" size={14} color="#166534" style={{ marginLeft: 4 }} />}
                      {item.status === 'PENDING' && <Ionicons name="time-outline" size={14} color="#854D0E" style={{ marginLeft: 4 }} />}
                      {item.status === 'REJECTED' && <Ionicons name="close-circle" size={14} color="#991B1B" style={{ marginLeft: 4 }} />}
                    </View>
                  </View>
                </View>

                {/* Why it was refused.
                    The officer has always had to give a reason -- the DTO
                    rejects a rejection without one -- but it was stored and
                    never shown, so a household saw a red icon and nothing
                    else. Told nothing, they cannot tell whether to photograph
                    the tree again or give up, and will do neither. */}
                {item.status === 'REJECTED' && (
                  <View style={styles.adminBubbleContainer}>
                    <View style={styles.rejectBubble}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 }}>
                        <Ionicons name="alert-circle" size={16} color="#991B1B" />
                        <Text variant="small" style={{ fontWeight: 'bold', color: '#991B1B' }}>
                          {item.reason
                            ? REVIEW_REASON_LABELS[item.reason as ReviewReason] ?? 'Not accepted'
                            : 'Not accepted'}
                        </Text>
                      </View>
                      <Text variant="paragraph" color="text">
                        {item.reason
                          ? REVIEW_REASON_FOR_HOUSEHOLD[item.reason as ReviewReason] ??
                            'Your officer did not accept this photo.'
                          : /* Rejected before reasons were required. Saying so
                               beats inventing one. */
                            'Your officer did not accept this photo. Please send a new one.'}
                      </Text>
                      <View style={styles.bubbleFooter}>
                        <Text variant="small" style={{ fontSize: 10, color: 'rgba(0,0,0,0.5)' }}>{timeString}</Text>
                      </View>
                    </View>
                  </View>
                )}

                {/* Admin Note Bubble */}
                {(item.note || item.verifierResponse?.note) && (
                  <View style={styles.adminBubbleContainer}>
                    <View style={styles.adminBubble}>
                      <Text variant="small" color="text" style={{ fontWeight: 'bold', marginBottom: 2 }}>Admin Note</Text>
                      <Text variant="paragraph" color="text">
                        {item.note || item.verifierResponse?.note}
                      </Text>
                      <View style={styles.bubbleFooter}>
                        <Text variant="small" style={{ fontSize: 10, color: 'rgba(0,0,0,0.5)' }}>{timeString}</Text>
                      </View>
                    </View>
                  </View>
                )}
              </View>
            );
          }}
          ListEmptyComponent={
            <View style={styles.centerContent}>
              <View style={styles.emptyBubble}>
                <Text variant="paragraph" color="textSecondary" style={{ textAlign: 'center' }}>No submissions yet. Tap 'Submit Round' to begin.</Text>
              </View>
            </View>
          }
        />
      )}

      {/* Full Width Bottom Button */}
      <View style={styles.bottomBar}>
        <TouchableOpacity 
          style={[styles.fullWidthBtn, { backgroundColor: actTheme.primaryColor }]} 
          onPress={() => setIsModalVisible(true)}
        >
          <Text variant="paragraph" color="white" style={{ fontWeight: '600', marginRight: 8 }}>Submit New Round</Text>
          <Ionicons name="add-circle-outline" size={24} color={colors.white} />
        </TouchableOpacity>
      </View>

      <Modal visible={isModalVisible} animationType="slide" presentationStyle="pageSheet">
        <SafeAreaView style={styles.modalContainer}>
          <View style={styles.modalHeader}>
            <Text variant="heading" color="text">New Submission</Text>
            <TouchableOpacity onPress={() => setIsModalVisible(false)}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>
          <ScrollView style={styles.modalBody}>
            {renderActivitySubmissionForm(typeIdentifier, version, formData, (key, val) => setFormData(p => ({ ...p, [key]: val })))}
          </ScrollView>
          <View style={styles.modalFooter}>
            <TouchableOpacity 
              style={[styles.submitBtn, { backgroundColor: actTheme.primaryColor }, (isSubmitting || uploading !== null) && styles.submitBtnDisabled]} 
              onPress={handleNewSubmission}
              disabled={isSubmitting || uploading !== null}
            >
              {isSubmitting || uploading !== null ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <ActivityIndicator color={colors.white} />
                  {/* Said out loud: a large video takes minutes, and a bare
                      spinner reads as a stuck app, which is what invites a
                      second tap. */}
                  <Text variant="paragraph" color="white" style={{ fontWeight: '600' }}>
                    {uploading !== null ? `Sending video ${Math.round(uploading * 100)}%` : 'Sending'}
                  </Text>
                </View>
              ) : (
                <Text variant="paragraph" color="white" style={{ fontWeight: '600' }}>Submit</Text>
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
  bgImage: { position: 'absolute', bottom: 0, width: '100%', height: '100%', opacity: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.spacing.xl, paddingTop: theme.spacing.lg, paddingBottom: theme.spacing.md, backgroundColor: 'transparent' },
  backBtn: { padding: theme.spacing.sm, marginLeft: -theme.spacing.sm },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.xl },
  listContent: { paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.xl, paddingTop: theme.spacing.md },
  systemBubble: { alignSelf: 'center', backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 16, marginBottom: theme.spacing.md },
  chatBubbleContainer: { alignItems: 'flex-end', marginBottom: theme.spacing.xs },
  chatBubble: { borderRadius: 12, borderBottomRightRadius: 4, padding: 8, paddingBottom: 4, maxWidth: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 1, elevation: 1 },
  chatImage: { width: 240, height: 160, borderRadius: 8, marginBottom: 6, backgroundColor: '#E2E8F0' },
  adminBubbleContainer: { alignItems: 'flex-start', marginTop: 4 },
  adminBubble: { backgroundColor: colors.white, borderRadius: 12, borderTopLeftRadius: 4, padding: 10, paddingBottom: 6, maxWidth: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 1, elevation: 1 },
  // Same shape as the admin bubble, but unmistakably a refusal: a household
  // scrolling a thread must not have to read the text to know which rounds
  // were turned down.
  rejectBubble: { backgroundColor: '#FEF2F2', borderRadius: 12, borderTopLeftRadius: 4, borderWidth: 1, borderColor: '#FECACA', padding: 10, paddingBottom: 6, maxWidth: '85%' },
  bubbleFooter: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 4 },
  emptyBubble: { backgroundColor: 'rgba(255,255,255,0.7)', padding: 12, borderRadius: 16 },
  dataBox: { marginTop: 2 },
  bottomBar: { padding: theme.spacing.lg, paddingBottom: theme.spacing.xl, backgroundColor: 'transparent' },
  fullWidthBtn: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', paddingVertical: 14, borderRadius: theme.borderRadius.full, shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.2, shadowRadius: 4, elevation: 4 },
  modalContainer: { flex: 1, backgroundColor: '#F8FAFC' },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: theme.spacing.xl, backgroundColor: colors.white, borderBottomWidth: 1, borderBottomColor: colors.border },
  modalBody: { flex: 1, padding: theme.spacing.xl },
  modalFooter: { padding: theme.spacing.xl, backgroundColor: colors.white, borderTopWidth: 1, borderTopColor: colors.border },
  submitBtn: { padding: theme.spacing.md, borderRadius: theme.borderRadius.md, alignItems: 'center' },
  submitBtnDisabled: { opacity: 0.6 },
  headerIconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F0FDF4', justifyContent: 'center', alignItems: 'center', marginRight: 12, marginLeft: 8 },
  
  // Image Viewer styles
  imageViewerContainer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', justifyContent: 'center', alignItems: 'center' },
  imageViewerCloseBtn: { position: 'absolute', top: 50, right: 20, zIndex: 10, padding: 10 },
  imageViewerImage: { width: '100%', height: '80%' },
});
