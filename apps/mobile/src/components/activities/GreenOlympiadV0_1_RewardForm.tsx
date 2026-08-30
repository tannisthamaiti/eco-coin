import React, { useEffect } from 'react';
import { View, StyleSheet, Image } from 'react-native';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import { formatCurrency } from '../../constants/currency';

interface Props {
  photoUrl: string | null;
  rewardKeys: string[];
  eventRewards: Record<string, number>;
  quantities: Record<string, number>;
  setQuantities: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  submissionData?: Record<string, any>;
}

/**
 * The officer's view of a Green Olympiad registration.
 *
 * The tree form asks "how many of each kind?" because a household plants a
 * countable number of trees. Here there is exactly one thing to decide -- is
 * this a genuine registration confirmation -- so a quantity box would be a
 * question with only one possible answer, and an officer who typed 2 into it
 * would silently double a 100000 payment.
 *
 * So the quantity is fixed at 1 and not editable. What the officer gets
 * instead is the evidence: the proof image large enough to read, and the
 * registration number typed by the student to check against it.
 */
export function GreenOlympiadV0_1_RewardForm({
  photoUrl,
  rewardKeys,
  eventRewards,
  quantities,
  setQuantities,
  submissionData,
}: Props) {
  const key = rewardKeys[0] ?? 'registration';
  const amount = eventRewards[key] ?? 0;

  // One registration, always. Set here rather than left to the officer,
  // because the approve button multiplies by this number.
  useEffect(() => {
    if (quantities[key] !== 1) setQuantities((p) => ({ ...p, [key]: 1 }));
  }, [key]);

  return (
    <View style={styles.container}>
      {photoUrl && (
        <View style={styles.photoContainer}>
          {/* contain, not cover: this is a screenshot with text on it, and
              cropping the edges off can remove the very line being checked. */}
          <Image source={{ uri: photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
        </View>
      )}

      <View style={styles.card}>
        <Text variant="subheading" style={{ marginBottom: 12 }}>Check the registration</Text>

        <View style={styles.row}>
          <Text variant="small" color="textSecondary">Registration number given</Text>
          <Text variant="paragraph" weight="bold">
            {submissionData?.registrationId?.trim() || 'Not provided'}
          </Text>
        </View>

        <View style={styles.payout}>
          <Ionicons name="school-outline" size={20} color={colors.primary} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="paragraph" weight="bold">Approving pays {formatCurrency(amount)}</Text>
            <Text variant="small" color="textSecondary">
              Once per student. Approve only if the proof shows a completed registration.
            </Text>
          </View>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  photoContainer: {
    width: '100%', height: 320, backgroundColor: '#E2E8F0',
    borderRadius: theme.borderRadius.lg, overflow: 'hidden', marginBottom: theme.spacing.lg,
  },
  card: {
    backgroundColor: colors.white, borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg, borderWidth: 1, borderColor: colors.border,
  },
  row: { paddingBottom: theme.spacing.md, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  payout: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    marginTop: theme.spacing.md,
  },
});
