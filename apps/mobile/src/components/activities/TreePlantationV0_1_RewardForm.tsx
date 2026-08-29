import React from 'react';
import { View, StyleSheet, TextInput, Image } from 'react-native';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { CURRENCY_NAME } from '../../constants/currency';

interface Props {
  photoUrl: string | null;
  rewardKeys: string[];
  eventRewards: Record<string, number>;
  quantities: Record<string, number>;
  setQuantities: React.Dispatch<React.SetStateAction<Record<string, number>>>;
}

export function TreePlantationV0_1_RewardForm({ photoUrl, rewardKeys, eventRewards, quantities, setQuantities }: Props) {
  return (
    <View style={styles.container}>
      {photoUrl && (
        <View style={styles.photoContainer}>
          <Image source={{ uri: photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
        </View>
      )}

      <View style={styles.rewardCard}>
        <Text variant="subheading" style={{ marginBottom: 16 }}>Select tree quantities</Text>
        {rewardKeys.map(key => (
          <View key={key} style={styles.rewardRow}>
            <View style={{ flex: 1 }}>
              <Text variant="paragraph" style={{ textTransform: 'capitalize' }}>{key}</Text>
              <Text variant="small" color="textSecondary">{eventRewards[key]} {CURRENCY_NAME} each</Text>
            </View>
            <TextInput
              style={styles.quantityInput}
              keyboardType="number-pad"
              value={String(quantities[key] || 0)}
              onChangeText={(val) => {
                const num = parseInt(val, 10);
                setQuantities(p => ({ ...p, [key]: isNaN(num) ? 0 : num }));
              }}
            />
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  photoContainer: { width: '100%', height: 250, backgroundColor: '#E2E8F0', borderRadius: theme.borderRadius.lg, overflow: 'hidden', marginBottom: theme.spacing.lg },
  rewardCard: { backgroundColor: colors.white, borderRadius: theme.borderRadius.lg, padding: theme.spacing.lg, borderWidth: 1, borderColor: colors.border },
  rewardRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: theme.spacing.sm, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  quantityInput: { borderWidth: 1, borderColor: colors.border, borderRadius: theme.borderRadius.sm, paddingHorizontal: 12, paddingVertical: 6, width: 60, textAlign: 'center', fontSize: 16 }
});
