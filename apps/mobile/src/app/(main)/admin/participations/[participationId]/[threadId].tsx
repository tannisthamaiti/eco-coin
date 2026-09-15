import React, { useCallback } from 'react';
import { View, StyleSheet, FlatList, ActivityIndicator, TouchableOpacity, Alert, Image, Modal, ScrollView, TextInput, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../../components/Text';
import { colors, theme } from '../../../../../styles/theme';
import { TreePlantationVersion0_1, reviewReasonsFor, REVIEW_REASON_LABELS, getRewardModel, type ReviewReason } from '@repo/shared';
import { useAdminSubmissions, useReviewActivityRound } from '../../../../../hooks/useEvents';
import { renderActivityRewardForm } from '../../../../../components/activities/FormRegistry';
import { FindingsCard } from '../../../../../components/FindingsCard';
import { CurrencyGrantField } from '../../../../../components/activities/CurrencyGrantField';
import { CURRENCY_NAME, formatCurrency } from '../../../../../constants/currency';

/** The round under review and the one before it: what an officer compares. */
const RECENT_ROUNDS = 2;
/** How many earlier rounds each tap on "Show earlier rounds" adds. */
const OLDER_STEP = 5;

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
  // From the same request that loads the thread -- no extra round trip.
  const tokens = (response as any)?.data?.tokens ?? null;

  const flatListRef = React.useRef<FlatList>(null);

  // ONLY THE LATEST ROUNDS AT FIRST. A tree claim gathers a round every 90
  // days, and rendering every round at once, each with a findings card that
  // asks the server for its checks, is slow and hard to read. The newest round
  // and the one before it show straight away; earlier rounds, and their
  // checks, load only when the officer asks for them.
  const [shownCount, setShownCount] = React.useState(RECENT_ROUNDS);
  const firstShown = Math.max(0, history.length - shownCount);
  const visibleRounds = history.slice(firstShown);
  const hiddenPending = history.slice(0, firstShown).filter((s: any) => s.status === 'PENDING').length;

  const hasApprovedSubmission = history.some((s: any) => s.status === 'APPROVED');
  
  const eventRewards = event?.creationData?.rewards || {};
  const rewardKeys = Object.keys(eventRewards);

  const [rewardModalVisible, setRewardModalVisible] = React.useState(false);
  const [activeSubmissionId, setActiveSubmissionId] = React.useState<string | null>(null);
  const [activePhotoUrl, setActivePhotoUrl] = React.useState<string | null>(null);
  const [imageViewerVisible, setImageViewerVisible] = React.useState(false);
  // Rejecting now asks why. The reason is required by the DTO, so there is no
  // path that refuses a household's claim without recording a cause.
  const [rejectId, setRejectId] = React.useState<string | null>(null);
  const [rejectReason, setRejectReason] = React.useState<ReviewReason | null>(null);
  const [rejectNote, setRejectNote] = React.useState('');
  const [quantities, setQuantities] = React.useState<Record<string, number>>({});
  // Kept as a string so an empty box stays empty rather than showing 0.
  const [grantAmount, setGrantAmount] = React.useState('');

  // Whether approving here pays Rainbow Currency at all. A tree earns a token,
  // which IS the round being approved -- so there is no amount to choose, and
  // showing a reward form with quantities invited an officer to set a price on
  // something that has none.
  const paysCurrency = getRewardModel(typeIdentifier).currency;

  // What this activity suggests crediting. A tree suggests nothing -- money on
  // top of the token is a deliberate act. An olympiad suggests the event's
  // configured figure, because currency is the whole reward there.
  const suggestedGrant = paysCurrency
    ? Number(eventRewards[rewardKeys[0] ?? 'registration']) || 0
    : 0;

  const handleReview = (submissionId: string, status: 'APPROVED' | 'REJECTED') => {
    if (status === 'REJECTED') {
      // Ask before refusing, not after.
      setRejectId(submissionId);
      setRejectReason(null);
      setRejectNote('');
      return;
    }

    // EVERY approval goes through the same sheet now, for both activities.
    // The officer may credit Rainbow Currency on any of them -- the activity
    // only decides what is suggested. Sending them down different paths is how
    // a tree ended up with no way to award anything at all.
    const submission = history.find((s: any) => s.id === submissionId);
    setActiveSubmissionId(submissionId);
    setActivePhotoUrl(submission?.data?.photoUrl || null);
    setGrantAmount(suggestedGrant > 0 ? String(suggestedGrant) : '');

    const initialQuantities: Record<string, number> = {};
    rewardKeys.forEach(k => (initialQuantities[k] = 0));
    setQuantities(initialQuantities);

    setRewardModalVisible(true);
  };

  const submitRejection = () => {
    if (!rejectId || !rejectReason) return;
    reviewRound({
      threadId,
      submissionId: rejectId,
      data: {
        status: 'REJECTED',
        reason: rejectReason,
        note: rejectNote.trim() || undefined,
        verifierResponse: { note: rejectNote.trim() || REVIEW_REASON_LABELS[rejectReason] },
      },
    });
    setRejectId(null);
  };

  const handleCreditCoins = () => {
    if (!activeSubmissionId) return;

    // The amount the officer actually typed. It is no longer derived from
    // species quantities: a tree earns a token whatever species it is, and
    // multiplying a count of plants by a price is what produced currency for
    // trees in the first place.
    const totalCoins = Math.floor(Number(grantAmount) || 0);

    reviewRound({
      threadId,
      submissionId: activeSubmissionId,
      data: {
        status: 'APPROVED',
        verifierResponse: {
          note: totalCoins > 0
            ? `Approved and credited ${formatCurrency(totalCoins)}.`
            : `Approved. No ${CURRENCY_NAME} credited.`,
          coinReward: totalCoins,
          breakdown: quantities,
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

        {/* WHAT THIS HOUSEHOLD ALREADY HOLDS.
            A reviewer deciding on one photograph needs the whole picture: how
            many trees are still standing, how many lapsed or died, and how
            close the household already is to this drive's ceiling. Without it
            every approval is made blind to the other nine. */}
        {tokens && (
          <View style={styles.tokenBar}>
            <View style={styles.tokenCounts}>
              {(['ACTIVE', 'LAPSED', 'PENDING', 'DEAD'] as const)
                .filter((k) => tokens.byState?.[k])
                .map((k) => (
                  <View key={k} style={styles.tokenChip}>
                    <View style={[styles.tokenDot, { backgroundColor: TOKEN_COLOUR[k] }]} />
                    <Text variant="small" style={styles.tokenChipText}>
                      {tokens.byState[k]} {k.toLowerCase()}
                    </Text>
                  </View>
                ))}
              {tokens.total === 0 && (
                <Text variant="small" color="textSecondary">No trees yet</Text>
              )}
            </View>
            <View style={styles.tokenGranted}>
              <Text variant="small" color="textSecondary" style={{ fontSize: 10 }}>TOKENS RECEIVED</Text>
              <Text variant="subheading" color="text" style={{ fontSize: 17, fontWeight: '800' }}>
                {tokens.granted}
                <Text variant="small" color="textSecondary" style={{ fontSize: 12, fontWeight: '400' }}>
                  {' '}/ {tokens.cap}
                </Text>
              </Text>
            </View>
          </View>
        )}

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
          // Held at the newest round until the officer opens earlier ones, so
          // loading older rounds does not throw them back to the bottom.
          onContentSizeChange={() => {
            if (shownCount === RECENT_ROUNDS) flatListRef.current?.scrollToEnd({ animated: false });
          }}
          onLayout={() => {
            if (shownCount === RECENT_ROUNDS) flatListRef.current?.scrollToEnd({ animated: false });
          }}
          data={visibleRounds}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={
            firstShown > 0 ? (
              <TouchableOpacity
                style={styles.olderBtn}
                onPress={() => setShownCount((n) => n + OLDER_STEP)}
                accessibilityLabel="Show earlier rounds"
              >
                <Ionicons name="time-outline" size={20} color={colors.primary} />
                <View style={{ flex: 1 }}>
                  <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>
                    Show {Math.min(OLDER_STEP, firstShown)} earlier round{Math.min(OLDER_STEP, firstShown) === 1 ? '' : 's'}
                  </Text>
                  <Text variant="small" color="textSecondary">
                    {firstShown} not shown{hiddenPending > 0 ? ` · ${hiddenPending} still waiting for review` : ''}
                  </Text>
                </View>
              </TouchableOpacity>
            ) : null
          }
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
              const prevDateString = new Date(visibleRounds[index - 1].submittedAt).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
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
                        if (['photoUrl', 'videoUrl', 'videoSource', 'photoSource', 'photoTakenAt', 'originalVideoUrl', 'videoPrepared'].includes(k)) return null;
                        return (
                          <Text key={k} variant="small" color="text" style={{ marginBottom: 2 }}>
                            <Text style={{ fontWeight: 'bold' }}>{k}: </Text>
                            {String(v)}
                          </Text>
                        );
                      })}
                    </View>

                    {/* Same reason as for a gallery video below: a chosen photo
                        may be old or downloaded, and a waste disposal round can
                        be paid without an officer seeing it first. */}
                    {item.data?.photoSource === 'uploaded' && (
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6 }}>
                        <Ionicons name="images-outline" size={16} color="#854D0E" style={{ marginTop: 1 }} />
                        <Text variant="small" style={{ color: '#854D0E', flex: 1 }}>
                          Photo chosen from the phone's gallery, not taken in the app.
                        </Text>
                      </View>
                    )}

                    {/* A video chosen from the gallery is weaker evidence than
                        one recorded in the app: it could be old, or of another
                        tree. Said plainly so the officer weighs it. */}
                    {item.data?.videoSource === 'uploaded' && (
                      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 6 }}>
                        <Ionicons name="images-outline" size={16} color="#854D0E" style={{ marginTop: 1 }} />
                        <Text variant="small" style={{ color: '#854D0E', flex: 1 }}>
                          Chosen from the phone's gallery, not recorded in the app.
                          {item.data?.videoPrepared?.trimmed
                            ? ` Only the first 30 seconds of a ${Math.round(item.data.videoPrepared.originalSeconds)}-second video were kept.`
                            : ''}
                        </Text>
                      </View>
                    )}

                    {/* The 30-second video, opened in the phone's own player
                        rather than embedded, so this screen needs no video
                        module. The frames the video check saved appear in the
                        findings below for a quick look. */}
                    {item.data?.videoUrl && (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(item.data.videoUrl)}
                        style={styles.videoTile}
                        accessibilityLabel="Play the 30-second video"
                      >
                        <Ionicons name="play-circle" size={40} color={colors.white} />
                        <Text variant="small" style={{ color: colors.white, fontWeight: '600' }}>Play 30-second video</Text>
                      </TouchableOpacity>
                    )}
                    {item.data?.originalVideoUrl && (
                      <TouchableOpacity
                        onPress={() => Linking.openURL(item.data.originalVideoUrl)}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}
                      >
                        <Ionicons name="film-outline" size={18} color={colors.textSecondary} />
                        <Text variant="small" color="textSecondary">Play the video as it was sent</Text>
                      </TouchableOpacity>
                    )}

                    {/* What the verification checks found. Advisory -- see
                        FindingsCard for why it is worded as an observation. */}
                    {(item.data?.photoUrl || item.data?.videoUrl) && <FindingsCard roundId={item.id} />}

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
            <Text variant="heading" color="text">
              {paysCurrency ? 'Approve registration' : 'Approve tree'}
            </Text>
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
              setQuantities,
              // The round being reviewed, so an activity's form can show the
              // evidence it actually needs -- a registration number to check
              // against a screenshot, for instance.
              submissionData: history.find((s: any) => s.id === activeSubmissionId)?.data,
            })}

            {/* What the token side of this approval does, for a tree. Stated
                because the currency box below is optional and an officer needs
                to know what happens if they leave it empty -- which is not
                "nothing". */}
            {!paysCurrency && (
              <View style={styles.tokenNote}>
                <Ionicons name="leaf" size={18} color="#166534" />
                <Text variant="small" color="textSecondary" style={{ flex: 1 }}>
                  Approving keeps this tree's token active. That happens whether or not you
                  credit {CURRENCY_NAME} below.
                </Text>
              </View>
            )}

            <CurrencyGrantField
              value={grantAmount}
              onChange={setGrantAmount}
              suggested={suggestedGrant}
              isPrimaryReward={paysCurrency}
            />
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
                  {Math.floor(Number(grantAmount) || 0) > 0
                    ? `Approve and credit ${formatCurrency(Math.floor(Number(grantAmount)))}`
                    : 'Approve'}
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </Modal>
      {/* Image Viewer Modal */}
      {/* WHY a claim was refused.
          A rejection without a recorded cause cannot be reviewed later -- not
          by an auditor, not by the household appealing it, and not by anyone
          asking which failures are common. The list is closed so the answers
          can be counted; the note carries anything it does not cover. */}
      <Modal visible={!!rejectId} animationType="slide" transparent onRequestClose={() => setRejectId(null)}>
        <View style={styles.rejectBackdrop}>
          <View style={styles.rejectSheet}>
            <View style={styles.rejectHeader}>
              <Text variant="subheading" color="text">Why are you rejecting this?</Text>
              <TouchableOpacity onPress={() => setRejectId(null)}>
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView style={{ maxHeight: 300 }}>
              {reviewReasonsFor(typeIdentifier).map((r) => {
                const on = rejectReason === r;
                return (
                  <TouchableOpacity
                    key={r}
                    style={[styles.reasonRow, on && styles.reasonRowOn]}
                    onPress={() => setRejectReason(r)}
                  >
                    {/* A tick as well as colour, never colour alone. */}
                    <Ionicons
                      name={on ? 'radio-button-on' : 'radio-button-off'}
                      size={20}
                      color={on ? colors.primary : colors.textSecondary}
                    />
                    <Text variant="paragraph" color={on ? 'primary' : 'text'} style={{ marginLeft: 10 }}>
                      {REVIEW_REASON_LABELS[r]}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <TextInput
              style={styles.reasonNote}
              placeholder={rejectReason === 'OTHER' ? 'Please say what was wrong' : 'Note for the household (optional)'}
              placeholderTextColor={colors.textSecondary}
              value={rejectNote}
              onChangeText={setRejectNote}
              multiline
              maxLength={500}
            />

            <TouchableOpacity
              style={[styles.rejectConfirm, !rejectReason && styles.rejectConfirmOff]}
              onPress={submitRejection}
              disabled={!rejectReason || isReviewing}
            >
              <Text variant="paragraph" style={{ color: '#fff', fontWeight: '700' }}>
                {isReviewing ? 'Rejecting…' : 'Reject this photo'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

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

// Matches the state colours used on the household's own wallet screen, so the
// same token reads the same way to both sides.
const TOKEN_COLOUR: Record<string, string> = {
  ACTIVE: '#16A34A', LAPSED: '#D97706', PENDING: '#2563EB', DEAD: '#DC2626',
};

const styles = StyleSheet.create({
  tokenBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    gap: 12, paddingHorizontal: theme.spacing.lg, paddingVertical: 10,
    backgroundColor: colors.white,
    borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  tokenCounts: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, flex: 1, minWidth: 0 },
  tokenChip: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  tokenDot: { width: 8, height: 8, borderRadius: 4 },
  tokenChipText: { fontSize: 12, color: colors.text },
  tokenGranted: { alignItems: 'flex-end' },
  rejectBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  rejectSheet: {
    backgroundColor: '#fff', borderTopLeftRadius: 18, borderTopRightRadius: 18,
    padding: theme.spacing.lg, paddingBottom: theme.spacing.xl,
  },
  rejectHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: theme.spacing.md,
  },
  reasonRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 12, paddingHorizontal: 10,
    borderRadius: 10, borderWidth: 1, borderColor: colors.border, marginBottom: 6,
  },
  reasonRowOn: { borderColor: colors.primary, backgroundColor: '#EEF2FF' },
  reasonNote: {
    borderWidth: 1, borderColor: colors.border, borderRadius: 10,
    padding: 12, minHeight: 64, textAlignVertical: 'top',
    marginTop: theme.spacing.md, color: colors.text,
  },
  rejectConfirm: {
    backgroundColor: '#DC2626', borderRadius: 12, paddingVertical: 14,
    alignItems: 'center', marginTop: theme.spacing.md,
  },
  rejectConfirmOff: { opacity: 0.4 },
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  safeArea: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: theme.spacing.xl, paddingTop: theme.spacing.lg, paddingBottom: theme.spacing.md, backgroundColor: 'transparent' },
  headerIconBox: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F0FDF4', justifyContent: 'center', alignItems: 'center', marginRight: 12, marginLeft: 8 },
  backBtn: { padding: theme.spacing.sm, marginLeft: -theme.spacing.sm },
  centerContent: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: theme.spacing.xl },
  listContent: { paddingHorizontal: theme.spacing.md, paddingBottom: theme.spacing.xxl, paddingTop: theme.spacing.md },
  systemBubble: { alignSelf: 'center', backgroundColor: 'rgba(0,0,0,0.05)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 16, marginBottom: theme.spacing.md },
  chatBubbleContainer: { alignItems: 'flex-start', marginBottom: theme.spacing.xs }, // Left side for user message
  // A set width, not maxWidth. Rows inside the bubble, including every row of
  // the findings card, use flex: 1 to wrap their text, which needs the bubble
  // to have a width of its own. Sized only by its content, a tree round, with
  // no photo to widen it, rendered as a tall empty block.
  chatBubble: { borderRadius: 12, borderTopLeftRadius: 4, padding: 8, paddingBottom: 4, width: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 1, elevation: 1 },
  videoTile: { height: 120, borderRadius: 10, marginTop: 6, backgroundColor: '#1F2937', alignItems: 'center', justifyContent: 'center', gap: 6 },
  olderBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: theme.spacing.md, borderRadius: theme.borderRadius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white },
  chatImage: { width: 240, height: 160, borderRadius: 8, marginBottom: 6, backgroundColor: '#E2E8F0' },
  adminBubbleContainer: { alignItems: 'flex-end', marginTop: 4 }, // Right side for admin note
  adminBubble: { backgroundColor: '#DCFCE7', borderRadius: 12, borderTopRightRadius: 4, padding: 10, paddingBottom: 6, maxWidth: '85%', shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.1, shadowRadius: 1, elevation: 1 },
  bubbleFooter: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', marginTop: 4 },
  dataBox: { marginTop: 2 },
  actionRow: { flexDirection: 'row', gap: theme.spacing.md, marginTop: theme.spacing.sm },
  actionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingVertical: 10, borderRadius: theme.borderRadius.md, borderWidth: 1 },
  approveBtn: { backgroundColor: '#F0FDF4', borderColor: '#16A34A' },
  rejectBtn: { backgroundColor: '#FEF2F2', borderColor: '#DC2626' },
  
  tokenNote: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#DCFCE7', borderRadius: theme.borderRadius.lg, padding: theme.spacing.md, marginTop: theme.spacing.md },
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
