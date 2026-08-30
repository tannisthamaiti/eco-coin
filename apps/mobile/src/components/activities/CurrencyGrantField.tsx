import React from 'react';
import { View, StyleSheet, TextInput, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { CURRENCY_NAME, formatCurrency } from '../../constants/currency';

interface Props {
  /** Current amount, as typed. Empty string means "credit nothing". */
  value: string;
  onChange: (next: string) => void;
  /** What the activity suggests: 0 for a tree, the event's figure for an olympiad. */
  suggested: number;
  /** True when this activity's whole reward is currency. */
  isPrimaryReward: boolean;
}

/**
 * How much Rainbow Currency, if any, this approval credits.
 *
 * The officer decides. The activity only SUGGESTS -- a Green Olympiad
 * registration proposes the event's figure because currency is the whole
 * reward there, while a tree proposes nothing because a tree earns a token and
 * money on top is a deliberate act, not a default.
 *
 * Empty means zero, and that has to be obvious rather than inferred: an
 * officer who leaves this alone on a tree must be certain they have not
 * quietly paid something.
 */
export function CurrencyGrantField({ value, onChange, suggested, isPrimaryReward }: Props) {
  const amount = Math.floor(Number(value) || 0);

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <Ionicons name="cash-outline" size={18} color={colors.primary} />
        <Text variant="paragraph" weight="bold" style={{ flex: 1 }}>
          {isPrimaryReward ? `${CURRENCY_NAME} to credit` : `Also credit ${CURRENCY_NAME}?`}
        </Text>
      </View>

      <Text variant="small" color="textSecondary" style={{ marginBottom: 10 }}>
        {isPrimaryReward
          ? 'Paid once, on approval. Change it if this registration warrants a different amount.'
          : `This tree already earns 1 token. Leave blank unless you are awarding ${CURRENCY_NAME} as well.`}
      </Text>

      <View style={styles.inputRow}>
        <TextInput
          style={styles.input}
          keyboardType="number-pad"
          value={value}
          onChangeText={(t) => onChange(t.replace(/[^0-9]/g, ''))}
          placeholder="0"
          placeholderTextColor={colors.textSecondary}
        />
        {suggested > 0 && amount !== suggested && (
          <TouchableOpacity style={styles.suggestBtn} onPress={() => onChange(String(suggested))}>
            <Text variant="small" color="primary" style={{ fontWeight: '700' }}>
              Use {suggested}
            </Text>
          </TouchableOpacity>
        )}
        {amount > 0 && (
          <TouchableOpacity style={styles.clearBtn} onPress={() => onChange('')}>
            <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      {/* States the outcome in words, so the officer confirms a sentence rather
          than a number in a box. */}
      <Text variant="small" style={[styles.outcome, amount > 0 && { color: '#166534' }]}>
        {amount > 0
          ? `Approving credits ${formatCurrency(amount)}.`
          : `Approving credits no ${CURRENCY_NAME}.`}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
    marginTop: theme.spacing.md,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
  },
  suggestBtn: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.primary,
  },
  clearBtn: { padding: 6 },
  outcome: { marginTop: 8, color: colors.textSecondary, fontWeight: '600' },
});
