import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../components/Text';
import { Button } from '../../../../components/Button';
import { theme, colors } from '../../../../styles/theme';
import { usePoll, useCastVote, useClosePoll } from '../../../../hooks/useVotes';
import { useUserProfiles } from '../../../../hooks/useUser';
import { useProfileStore } from '../../../../store/profileStore';

export default function PollDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  
  const { data: poll, isLoading, isError, refetch } = usePoll(id!);
  const { mutate: castVote, isPending: isVoting } = useCastVote();
  const { mutate: closePoll, isPending: isClosing } = useClosePoll();
  
  const { data: profilesData } = useUserProfiles();
  const { activeProfileId } = useProfileStore();
  const profiles = profilesData?.profiles || [];
  const selectedProfile = activeProfileId 
    ? profiles.find((p: any) => p.accountId === activeProfileId) || profiles[0]
    : profiles[0];
  const isAdmin = selectedProfile?.role === 'ADMIN';

  const [selectedChoiceId, setSelectedChoiceId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'VOTE' | 'RESULT'>('VOTE');

  if (isLoading) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (isError || !poll) {
    return (
      <SafeAreaView style={styles.loadingContainer}>
        <Text variant="paragraph" color="error">Failed to load poll details.</Text>
        <Button title="Go Back" onPress={() => router.back()} style={{ marginTop: 16 }} />
      </SafeAreaView>
    );
  }

  const hasVoted = poll.userVote !== null;
  const isPollActive = poll.status === 'ACTIVE';

  const handleVote = () => {
    if (!selectedChoiceId) {
      Alert.alert("Selection Required", "Please select an option before casting your vote.");
      return;
    }
    
    castVote({ pollId: id!, payload: { choiceId: selectedChoiceId } }, {
      onSuccess: () => {
        Alert.alert("Success", "Your vote has been cast successfully!");
      },
      onError: (err: any) => {
        Alert.alert("Error", err.response?.data?.message || "Failed to cast vote.");
      }
    });
  };

  const handleClosePoll = () => {
    Alert.alert(
      "Close Poll",
      "Are you sure you want to close this poll? Voting will stop immediately.",
      [
        { text: "Cancel", style: "cancel" },
        { 
          text: "Close Poll", 
          style: "destructive", 
          onPress: () => {
            closePoll(id!, {
              onSuccess: () => {
                Alert.alert("Success", "The poll has been closed.");
              },
              onError: (err: any) => {
                Alert.alert("Error", err.response?.data?.message || "Failed to close poll.");
              }
            });
          }
        }
      ]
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

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text variant="subheading" style={{ flex: 1, textAlign: 'center', marginRight: isAdmin && isPollActive ? 0 : 40 }}>
          Poll Details
        </Text>
        {isAdmin && isPollActive && (
          <TouchableOpacity 
            onPress={handleClosePoll} 
            disabled={isClosing}
            style={{ padding: 8 }}
          >
            <Ionicons name="stop-circle" size={24} color={colors.error} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.pollHeader}>
          <View style={[styles.statusBadge, { backgroundColor: getStatusColor(poll.status) }]}>
            <Text variant="small" style={{ color: '#fff', fontSize: 10, fontWeight: 'bold' }}>
              {poll.status}
            </Text>
          </View>
          
        </View>

        <Text variant="heading" style={styles.title}>{poll.title}</Text>
        
        {poll.description && (
          <Text variant="paragraph" color="textSecondary" style={styles.description}>
            {poll.description}
          </Text>
        )}

        <View style={styles.divider} />

        <View style={styles.tabContainer}>
          <TouchableOpacity 
            style={[styles.tab, activeTab === 'VOTE' && styles.tabActive]} 
            onPress={() => setActiveTab('VOTE')}
          >
            <Text variant="paragraph" weight="bold" style={{ color: activeTab === 'VOTE' ? colors.primary : colors.textSecondary }}>My Vote</Text>
          </TouchableOpacity>
          <TouchableOpacity 
            style={[styles.tab, activeTab === 'RESULT' && styles.tabActive]} 
            onPress={() => setActiveTab('RESULT')}
          >
            <Text variant="paragraph" weight="bold" style={{ color: activeTab === 'RESULT' ? colors.primary : colors.textSecondary }}>Result</Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'VOTE' ? (
          <>
            <Text variant="subheading" style={styles.optionsTitle}>
              {hasVoted ? "Your Vote" : "Options"}
            </Text>

            <View style={styles.choicesContainer}>
          {poll.choices.map((choice: any) => {
            const isSelected = selectedChoiceId === choice.id;
            const isVotedChoice = poll.userVote === choice.id;
            const isDisabled = hasVoted || !isPollActive;
            
            // If user has voted, we highlight the one they voted for.
            // If they haven't voted, we highlight the one they selected.
            const highlight = hasVoted ? isVotedChoice : isSelected;

            return (
              <TouchableOpacity
                key={choice.id}
                style={[
                  styles.choiceCard,
                  highlight && styles.choiceCardActive,
                  isDisabled && !highlight && styles.choiceCardDisabled
                ]}
                onPress={() => !isDisabled && setSelectedChoiceId(choice.id)}
                activeOpacity={isDisabled ? 1 : 0.7}
              >
                <View style={styles.choiceRow}>
                  <View style={[styles.radio, highlight && styles.radioActive]}>
                    {highlight && <View style={styles.radioInner} />}
                  </View>
                  <Text 
                    variant="paragraph" 
                    weight={highlight ? 'bold' : 'medium'}
                    style={{ color: highlight ? '#ffffff' : colors.text, flex: 1 }}
                  >
                    {choice.text}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
            </View>

            {!hasVoted && isPollActive && (
              <Button 
                title={isVoting ? "Submitting..." : "Submit Vote"} 
                onPress={handleVote} 
                disabled={!selectedChoiceId || isVoting}
                style={styles.submitBtn}
              />
            )}

            {hasVoted && (
              <View style={styles.votedMessage}>
                <Ionicons name="checkmark-circle" size={24} color={colors.success} style={{ marginRight: 8 }} />
                <Text variant="paragraph" color="text" weight="bold">
                  You have successfully cast your vote on this poll.
                </Text>
              </View>
            )}

            {!isPollActive && poll.status !== 'COMPLETED' && !hasVoted && (
              <View style={styles.infoMessage}>
                <Ionicons name="information-circle" size={24} color={colors.textSecondary} style={{ marginRight: 8 }} />
                <Text variant="paragraph" color="textSecondary">
                  Voting is currently closed for this poll.
                </Text>
              </View>
            )}
          </>
        ) : (
          <View style={styles.choicesContainer}>
            {poll.status === 'COMPLETED' && poll.results ? (
              (() => {
                const sortedChoices = [...poll.choices].map(c => ({
                  ...c,
                  votes: poll.results[c.id] || 0
                })).sort((a, b) => b.votes - a.votes);

                return sortedChoices.map((choice, index) => {
                  const isWinner = index === 0 && choice.votes > 0;
                  return (
                    <View 
                      key={choice.id} 
                      style={[
                        styles.choiceCard, 
                        isWinner && { borderColor: colors.success, backgroundColor: '#ECFDF5' }
                      ]}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text variant="paragraph" weight={isWinner ? 'bold' : 'medium'} style={{ flex: 1, color: isWinner ? '#065F46' : colors.text }}>
                          {choice.text}
                        </Text>
                        <View style={[styles.resultBadge, isWinner && { borderColor: colors.success }]}>
                          <Text variant="small" weight="bold" style={{ color: isWinner ? colors.success : colors.primary }}>
                            {choice.votes} Votes
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                });
              })()
            ) : (
              <View style={styles.infoMessage}>
                <Ionicons name="time" size={24} color={colors.textSecondary} style={{ marginRight: 8 }} />
                <Text variant="paragraph" color="textSecondary">
                  Results will be available once the poll is completed.
                </Text>
              </View>
            )}
          </View>
        )}

      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: theme.colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: theme.spacing.lg,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  backBtn: {
    width: 40,
    height: 40,
    justifyContent: 'center',
  },
  content: {
    padding: theme.spacing.lg,
    paddingBottom: theme.spacing.xxl,
  },
  pollHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  title: {
    marginBottom: 8,
  },
  description: {
    lineHeight: 22,
    marginBottom: 16,
  },
  divider: {
    height: 1,
    backgroundColor: theme.colors.border,
    marginTop: 16,
    marginBottom: 0,
  },
  tabContainer: {
    flexDirection: 'row',
    marginBottom: 24,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.border,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  tabActive: {
    borderBottomColor: colors.primary,
  },
  optionsTitle: {
    marginBottom: 16,
  },
  choicesContainer: {
    gap: 12,
  },
  choiceCard: {
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.borderRadius.md,
    padding: 16,
    backgroundColor: theme.colors.surface,
  },
  choiceCardActive: {
    borderColor: colors.primary,
    backgroundColor: theme.colors.primary || '#e0f2fe',
  },
  choiceCardDisabled: {
    opacity: 0.6,
    backgroundColor: '#f9fafb',
  },
  choiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  radio: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: colors.textSecondary,
    marginRight: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  radioActive: {
    borderColor: '#ffffff',
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#ffffff',
  },
  resultBadge: {
    marginTop: 12,
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  submitBtn: {
    marginTop: 32,
  },
  votedMessage: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 32,
    padding: 16,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.success,
  },
  infoMessage: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 32,
    padding: 16,
    backgroundColor: theme.colors.surface,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: theme.colors.border,
  }
});
