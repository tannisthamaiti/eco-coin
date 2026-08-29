import React from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useMyTokens } from '../hooks/useEvents';
import type { TreeToken } from '../api/event.api';

/**
 * The household's tree tokens -- one per tree, each with its own life.
 *
 * A single balance cannot say what a household needs to know here: which trees
 * still count, which have lapsed and can be brought back with one photo, and
 * which are gone for good. So the tokens are listed individually, grouped by
 * the participation that produced them.
 *
 * The three states are never collapsed into two. LAPSED is recoverable and
 * DEAD is not, and a household told only "inactive" would not know whether to
 * go and photograph the tree or plant another.
 */

// Exported so the notifications bell speaks the same visual language: a lapsed
// token must be the same amber in both places, or the two screens describe the
// same tree differently.
export const STATE: Record<
  TreeToken['state'],
  { label: string; colour: string; bg: string; icon: any; hint: string }
> = {
  ACTIVE:  { label: 'Active',  colour: '#166534', bg: '#DCFCE7', icon: 'checkmark-circle',
             hint: 'Counting towards your benefit' },
  LAPSED:  { label: 'Lapsed',  colour: '#92400E', bg: '#FEF3C7', icon: 'time-outline',
             hint: 'Send a new photo to bring it back' },
  DEAD:    { label: 'Dead',    colour: '#991B1B', bg: '#FEE2E2', icon: 'close-circle',
             hint: 'Recorded as dead — cannot be revived' },
  PENDING: { label: 'Waiting', colour: '#1E40AF', bg: '#DBEAFE', icon: 'hourglass-outline',
             hint: 'Waiting for your photo to be checked' },
};

export function TreeTokens() {
  const { data, isLoading, isError } = useMyTokens();

  if (isLoading) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  // A failed load is not an empty wallet, and must not look like one.
  if (isError) {
    return (
      <View style={styles.centre}>
        <Text variant="small" color="textSecondary">Could not load your trees.</Text>
      </View>
    );
  }

  const tokens = data?.data?.tokens ?? [];
  const summary = data?.data?.summary ?? {};

  if (tokens.length === 0) {
    return (
      <View style={styles.centre}>
        <Ionicons name="leaf-outline" size={28} color={colors.textSecondary} />
        <Text variant="small" color="textSecondary" style={{ marginTop: 6, textAlign: 'center' }}>
          No trees yet. Join a drive and send a photo of what you plant.
        </Text>
      </View>
    );
  }

  // Batches are participations: t1x came from the first drive joined, t2x the
  // next. Grouping by it is what makes the codes legible.
  const batches = [...new Set(tokens.map((t) => t.batch_no))].sort((a, b) => a - b);

  return (
    <View>
      <View style={styles.summary}>
        {(['ACTIVE', 'LAPSED', 'PENDING', 'DEAD'] as const)
          .filter((k) => summary[k])
          .map((k) => (
            <View key={k} style={[styles.pill, { backgroundColor: STATE[k].bg }]}>
              <Ionicons name={STATE[k].icon} size={13} color={STATE[k].colour} />
              <Text variant="small" style={[styles.pillText, { color: STATE[k].colour }]}>
                {summary[k]} {STATE[k].label.toLowerCase()}
              </Text>
            </View>
          ))}
      </View>

      {batches.map((batch) => {
        const inBatch = tokens.filter((t) => t.batch_no === batch);
        return (
          <View key={batch} style={{ marginBottom: theme.spacing.md }}>
            <Text variant="small" color="textSecondary" style={styles.batchLabel}>
              {inBatch[0]?.event_title ?? `Drive ${batch}`}
            </Text>

            {inBatch.map((t) => {
              const s = STATE[t.state] ?? STATE.PENDING;
              return (
                <View key={t.token_code} style={styles.row}>
                  <View style={[styles.code, { backgroundColor: s.bg }]}>
                    <Text variant="small" style={[styles.codeText, { color: s.colour }]}>
                      {t.token_code}
                    </Text>
                  </View>

                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={styles.stateRow}>
                      <Ionicons name={s.icon} size={14} color={s.colour} />
                      <Text variant="small" style={{ color: s.colour, fontWeight: '700', marginLeft: 4 }}>
                        {s.label}
                      </Text>
                    </View>
                    <Text variant="small" color="textSecondary" style={{ fontSize: 11 }}>
                      {s.hint}
                    </Text>
                    {/* When it lapses matters more than when it was proved --
                        it is the date the household can still act before. */}
                    {t.state === 'ACTIVE' && t.expires_at && (
                      <Text variant="small" color="textSecondary" style={{ fontSize: 10, marginTop: 1 }}>
                        Next photo due by{' '}
                        {new Date(t.expires_at).toLocaleDateString(undefined, {
                          day: 'numeric', month: 'short', year: 'numeric',
                        })}
                      </Text>
                    )}
                  </View>
                </View>
              );
            })}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: 'center', paddingVertical: theme.spacing.lg },
  summary: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: theme.spacing.md },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 9, paddingVertical: 4, borderRadius: 12,
  },
  pillText: { fontSize: 11, fontWeight: '700' },
  batchLabel: { fontSize: 11, fontWeight: '700', marginBottom: 6, textTransform: 'uppercase' },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: colors.white, borderRadius: theme.borderRadius.md,
    borderWidth: 1, borderColor: colors.border,
    padding: 10, marginBottom: 6,
  },
  code: { width: 44, height: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  codeText: { fontSize: 14, fontWeight: '800' },
  stateRow: { flexDirection: 'row', alignItems: 'center' },
});
