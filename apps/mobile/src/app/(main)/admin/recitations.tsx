import React, { useState } from 'react';
import { View, StyleSheet, FlatList, TouchableOpacity, ActivityIndicator, Alert, Linking } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Text } from '../../../components/Text';
import { colors } from '../../../styles/theme';
import { recitationApi, type RecitationQueueItem } from '../../../api/recitation.api';

const OUTCOME_ICON: Record<string, { icon: keyof typeof Ionicons.glyphMap; color: string }> = {
  pass: { icon: 'checkmark-circle', color: colors.success },
  borderline: { icon: 'help-circle', color: colors.warning },
  fail: { icon: 'close-circle', color: colors.error },
  error: { icon: 'alert-circle', color: colors.textSecondary },
};

/**
 * Officers: recitations the worker has finished with. "passed" means every clip
 * matched its stanza; "review" means at least one was a close call or could not
 * be checked. Each clip can be opened and listened to before deciding.
 * Approving credits the reward (once per attempt, enforced by the database).
 */
export default function AdminRecitationsScreen() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'passed,review' | 'failed'>('passed,review');
  const queue = useQuery({ queryKey: ['recitations', 'queue', filter], queryFn: () => recitationApi.queue(filter) });

  const decide = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: 'APPROVED' | 'REJECTED' }) =>
      recitationApi.review(id, { decision }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['recitations', 'queue'] }),
    onError: (e: Error) => Alert.alert('Error', e.message),
  });

  const confirm = (item: RecitationQueueItem, decision: 'APPROVED' | 'REJECTED') =>
    Alert.alert(
      decision === 'APPROVED' ? 'Approve and credit?' : 'Reject?',
      decision === 'APPROVED' ? `${item.accountId} receives ${item.reward}.` : `${item.accountId} receives nothing.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: decision === 'APPROVED' ? 'Approve' : 'Reject', onPress: () => decide.mutate({ id: item.id, decision }) },
      ],
    );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text variant="heading">Recitations</Text>
        <View style={styles.tabs}>
          {(['passed,review', 'failed'] as const).map((f) => (
            <TouchableOpacity key={f} onPress={() => setFilter(f)} style={[styles.tab, filter === f && styles.tabOn]}>
              <Text variant="small" weight="bold" style={{ color: filter === f ? colors.white : colors.text }}>
                {f === 'failed' ? 'Failed' : 'To decide'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {queue.isLoading ? (
        <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
      ) : (
        <FlatList
          data={queue.data ?? []}
          keyExtractor={(a) => a.id}
          contentContainerStyle={{ padding: 16, gap: 12 }}
          ListEmptyComponent={<Text color="textSecondary" style={{ textAlign: 'center', marginTop: 40 }}>Nothing waiting.</Text>}
          renderItem={({ item }) => (
            <View style={styles.card}>
              <View style={styles.row}>
                <Text weight="bold" style={{ flex: 1 }}>{item.accountId}</Text>
                <Text variant="small" color="textSecondary">{item.status}</Text>
              </View>
              <Text variant="small" color="textSecondary">
                Sent {item.submittedAt ? new Date(item.submittedAt).toLocaleString() : '-'}
              </Text>
              {item.stanzas.map((s, i) => {
                const r = item.results.find((x) => x.stanza === s.id);
                const o = OUTCOME_ICON[r?.outcome ?? 'error']!;
                const url = item.clipUrls[s.id];
                return (
                  <TouchableOpacity key={s.id} style={styles.clip} disabled={!url} onPress={() => url && Linking.openURL(url)}>
                    <Ionicons name={o.icon} size={22} color={o.color} />
                    <Text variant="small" style={{ flex: 1 }} numberOfLines={1}>
                      {i + 1}. {s.lines[0]}
                    </Text>
                    <Text variant="small" color="textSecondary">
                      {r?.score != null ? `${r.score.toFixed(2)} / ${r.decoyMax?.toFixed(2)}` : r?.detail ?? ''}
                    </Text>
                    {url && <Ionicons name="play-circle-outline" size={22} color={colors.primary} />}
                  </TouchableOpacity>
                );
              })}
              <View style={styles.row}>
                <TouchableOpacity style={[styles.decide, { backgroundColor: colors.error }]} onPress={() => confirm(item, 'REJECTED')}>
                  <Ionicons name="close" size={20} color={colors.white} />
                  <Text weight="bold" style={{ color: colors.white }}>Reject</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.decide, { backgroundColor: colors.success }]} onPress={() => confirm(item, 'APPROVED')}>
                  <Ionicons name="checkmark" size={20} color={colors.white} />
                  <Text weight="bold" style={{ color: colors.white }}>Approve</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  header: { padding: 16, gap: 12 },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.surface },
  tabOn: { backgroundColor: colors.primary },
  card: { padding: 14, borderRadius: 14, borderWidth: 1, borderColor: colors.border, gap: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  clip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6 },
  decide: {
    flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    paddingVertical: 12, borderRadius: 24,
  },
});
