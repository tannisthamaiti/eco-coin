import React from 'react';
import { View, StyleSheet, Image, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useRoundDuplicates } from '../hooks/useEvents';

/**
 * Earlier photos that resemble this round's, shown beside it for the reviewer.
 *
 * WORDED AS OBSERVATION, NOT ACCUSATION. Neither signal is proof: two saplings
 * genuinely planted three metres apart in one yard look exactly like a
 * duplicate, and a household planting several trees is the normal case under a
 * per-beneficiary cap. A reviewer who reads this as "fraud detected" will
 * reject honest claims, so it says what was measured and leaves the judgement
 * where it belongs.
 *
 * It also distinguishes three states that are easy to conflate, and getting
 * this wrong is how a photo with no checks at all reads as a clean one:
 *
 *   not checked   this activity declares no duplicate policy
 *   checked, none nothing resembled it
 *   matches       listed below, with what was measured
 */
export function DuplicateNotice({ roundId }: { roundId: string }) {
  const { data, isLoading, isError } = useRoundDuplicates(roundId);

  if (isLoading) {
    return (
      <View style={styles.row}>
        <Ionicons name="hourglass-outline" size={13} color={colors.textSecondary} />
        <Text variant="small" color="textSecondary" style={styles.rowText}>
          Checking for similar photos…
        </Text>
      </View>
    );
  }

  // A failed lookup is not a clean result, and must not look like one.
  if (isError) {
    return (
      <View style={styles.row}>
        <Ionicons name="alert-circle-outline" size={13} color={colors.warning} />
        <Text variant="small" color="textSecondary" style={styles.rowText}>
          Could not check for similar photos.
        </Text>
      </View>
    );
  }

  const checked = data?.data?.checked;
  const matches = data?.data?.matches ?? [];

  if (!checked) {
    return (
      <View style={styles.row}>
        <Ionicons name="help-circle-outline" size={13} color={colors.textSecondary} />
        <Text variant="small" color="textSecondary" style={styles.rowText}>
          Not checked for similar photos.
        </Text>
      </View>
    );
  }

  if (matches.length === 0) {
    return (
      <View style={styles.row}>
        <Ionicons name="checkmark-circle-outline" size={13} color={colors.success} />
        <Text variant="small" color="textSecondary" style={styles.rowText}>
          No similar photos found.
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <View style={styles.header}>
        <Ionicons name="albums-outline" size={14} color={colors.warning} />
        <Text variant="small" style={styles.headerText}>
          {matches.length} similar photo{matches.length !== 1 ? 's' : ''} already submitted
        </Text>
      </View>

      {matches.map((m) => {
        // Say which signal fired and what it measured, rather than a verdict.
        const reasons: string[] = [];
        if (m.hash_distance !== null && m.hash_distance <= 5) {
          reasons.push(
            m.hash_distance === 0
              ? 'identical image'
              : `near-identical image (${m.hash_distance}/64 bits differ)`,
          );
        }
        if (m.metres_apart !== null && m.metres_apart <= 25) {
          reasons.push(`${Math.round(m.metres_apart)} m away`);
        }

        return (
          <View key={m.round_id} style={styles.match}>
            {m.photo_url?.startsWith('http') ? (
              <Image source={{ uri: m.photo_url }} style={styles.thumb} resizeMode="cover" />
            ) : (
              <View style={[styles.thumb, styles.thumbBlank]}>
                <Ionicons name="image-outline" size={16} color={colors.textSecondary} />
              </View>
            )}

            <View style={styles.matchBody}>
              {/* The same household re-photographing its own tree is a
                  different problem from two households claiming one tree.
                  Naming which it is stops the reviewer having to work it out. */}
              <Text variant="small" style={styles.who}>
                {m.same_household ? 'Same household' : m.user_name || 'Another household'}
                {!m.same_household && m.account_id ? ` · ${m.account_id}` : ''}
              </Text>
              <Text variant="small" color="textSecondary">
                {reasons.join(' · ') || 'related'}
              </Text>
              <Text variant="small" color="textSecondary" style={{ fontSize: 10 }}>
                {new Date(m.created_at).toLocaleDateString(undefined, {
                  day: 'numeric', month: 'short', year: 'numeric',
                })}
              </Text>
            </View>
          </View>
        );
      })}

      <Text variant="small" color="textSecondary" style={styles.caveat}>
        A match is not proof. Trees planted close together in one plot look the
        same to these checks.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  rowText: { fontSize: 11 },
  box: {
    marginTop: 8,
    borderRadius: theme.borderRadius.md,
    backgroundColor: 'rgba(245, 158, 11, 0.08)',
    borderLeftWidth: 3,
    borderLeftColor: colors.warning,
    padding: 8,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 },
  headerText: { fontSize: 11, fontWeight: '700', color: '#92400E' },
  match: { flexDirection: 'row', gap: 8, marginBottom: 6, alignItems: 'center' },
  thumb: { width: 38, height: 38, borderRadius: 6, backgroundColor: colors.surface },
  thumbBlank: { alignItems: 'center', justifyContent: 'center' },
  matchBody: { flex: 1, minWidth: 0 },
  who: { fontSize: 11, fontWeight: '700', color: colors.text },
  caveat: { fontSize: 10, fontStyle: 'italic', marginTop: 2 },
});
