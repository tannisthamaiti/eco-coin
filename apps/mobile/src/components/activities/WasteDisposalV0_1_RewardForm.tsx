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
 * The officer's view of a waste disposal round.
 *
 * An officer only sees one of these when the automatic rule did not approve
 * it: a check failed, could not run, or the household was past its daily
 * limit. The checks card beside the round says which. So this form is about
 * the evidence the rule could not settle, the photo and where it was taken.
 *
 * One disposal per round, so the quantity is fixed at 1, as for a registration.
 * An editable box would let an officer multiply the payment by mistake.
 */
export function WasteDisposalV0_1_RewardForm({
  photoUrl,
  rewardKeys,
  eventRewards,
  quantities,
  setQuantities,
  submissionData,
}: Props) {
  const key = rewardKeys[0] ?? 'disposal';
  const amount = eventRewards[key] ?? 0;
  const lat = Number(submissionData?.latitude);
  const lng = Number(submissionData?.longitude);

  useEffect(() => {
    if (quantities[key] !== 1) setQuantities((p) => ({ ...p, [key]: 1 }));
  }, [key]);

  return (
    <View style={styles.container}>
      {photoUrl && (
        <View style={styles.photoContainer}>
          <Image source={{ uri: photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        </View>
      )}

      <View style={styles.card}>
        <Text variant="subheading" style={{ marginBottom: 12 }}>Check the disposal</Text>

        <View style={styles.row}>
          <Text variant="small" color="textSecondary">Where the photo was taken</Text>
          <Text variant="paragraph" weight="bold">
            {Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'No location'}
          </Text>
        </View>

        {submissionData?.notes ? (
          <View style={styles.row}>
            <Text variant="small" color="textSecondary">Household's note</Text>
            <Text variant="paragraph">{submissionData.notes}</Text>
          </View>
        ) : null}

        <View style={styles.payout}>
          <Ionicons name="trash-bin-outline" size={20} color="#0E7490" />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="paragraph" weight="bold">Approving pays {formatCurrency(amount)}</Text>
            <Text variant="small" color="textSecondary">
              Not approved automatically. See the checks for why before deciding.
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
  row: { paddingBottom: theme.spacing.md, marginBottom: theme.spacing.sm, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  payout: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: theme.spacing.md },
});
