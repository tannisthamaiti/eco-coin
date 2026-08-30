import React from 'react';
import { View, StyleSheet, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useMyTokens } from '../hooks/useEvents';
import { formatDeadline, parseServerDate } from '../utils/deadline';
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

  const active = summary.ACTIVE ?? 0;
  const pending = summary.PENDING ?? 0;
  const lapsed = summary.LAPSED ?? 0;
  const dead = summary.DEAD ?? 0;
  const inactive = lapsed + dead;

  // The soonest deadline across every active token: with counts instead of
  // rows, this is the only thing left that tells a household WHEN to act.
  const nextDue = tokens
    .filter((t) => t.state === 'ACTIVE' && t.expires_at)
    .map((t) => t.expires_at as string)
    .sort((a, b) => parseServerDate(a) - parseServerDate(b))[0];

  return (
    <View>
      <View style={styles.counts}>
        <Count n={active} label="Active" state="ACTIVE" />
        <Count n={inactive} label="Inactive" state="LAPSED" />
        <Count n={pending} label="Pending" state="PENDING" />
      </View>

      {/* Inactive is two very different situations and the split has to survive
          the summary: a lapsed tree comes back the moment a photo is approved,
          a dead one never does. A household shown one number would not know
          whether going out with a camera is worth anything. */}
      {inactive > 0 && (
        <Text variant="small" color="textSecondary" style={styles.note}>
          {lapsed > 0 && `${lapsed} can come back with a new photo`}
          {lapsed > 0 && dead > 0 && ' · '}
          {dead > 0 && `${dead} recorded dead`}
        </Text>
      )}

      {active > 0 && nextDue && (
        <Text variant="small" color="textSecondary" style={styles.note}>
          Next photo due {formatDeadline(nextDue)}
        </Text>
      )}

      {pending > 0 && (
        <Text variant="small" color="textSecondary" style={styles.note}>
          {pending === 1 ? '1 tree is' : `${pending} trees are`} waiting to be checked
        </Text>
      )}
    </View>
  );
}

function Count({ n, label, state }: { n: number; label: string; state: TreeToken['state'] }) {
  const s = STATE[state];
  return (
    <View style={[styles.countBox, { backgroundColor: s.bg }]}>
      <Text variant="heading" style={[styles.countNumber, { color: s.colour }]}>{n}</Text>
      <Text variant="small" style={[styles.countLabel, { color: s.colour }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  centre: { alignItems: 'center', paddingVertical: theme.spacing.lg },
  counts: { flexDirection: 'row', gap: 10 },
  countBox: {
    flex: 1,
    borderRadius: theme.borderRadius.lg,
    paddingVertical: 14,
    alignItems: 'center',
  },
  countNumber: { fontSize: 30, fontWeight: '800', lineHeight: 36 },
  countLabel: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  note: { fontSize: 12, marginTop: 10 },
});
