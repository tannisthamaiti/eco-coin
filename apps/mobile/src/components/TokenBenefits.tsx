import React from 'react';
import { View, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useMyTokens } from '../hooks/useEvents';
import { CURRENCY_NAME } from '../constants/currency';

/**
 * What this month's tokens are worth to the household.
 *
 * The count that decides a benefit is taken on the first of the month, not at
 * this instant. Tokens change state daily and a benefit is monthly, so
 * something has to reconcile the two, and a cut-off is the only version a
 * household can be told once and rely on. A tree that goes inactive on the
 * third does not stop that month's milk.
 *
 * That does mean the number here can disagree with the tree counts higher up
 * the screen. The disagreement is explained rather than hidden: showing a
 * benefit that quietly contradicts the tokens on the same page is how a
 * household stops believing either figure.
 */
export function TokenBenefits({ onSelect }: { onSelect?: (benefit: any) => void }) {
  const { data } = useMyTokens();
  const ent = (data as any)?.data?.entitlement;
  if (!ent) return null;

  const { activeAtAssessment, changeSinceAssessment, benefits = [], assessedOn } = ent;
  const month = new Date(assessedOn).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const earned = benefits.filter((b: any) => b.earned);

  return (
    <View>
      <View style={styles.headRow}>
        <Text variant="cardInfo" weight="bold">
          {activeAtAssessment} active on 1 {month.split(' ')[0]}
        </Text>
        <Text variant="small" color="textSecondary">assessed monthly</Text>
      </View>

      {changeSinceAssessment !== 0 && (
        <View style={styles.changeNote}>
          <Ionicons
            name={changeSinceAssessment > 0 ? 'arrow-up-circle-outline' : 'information-circle-outline'}
            size={16}
            color="#8a5a12"
          />
          <Text variant="small" style={{ flex: 1, color: '#8a5a12' }}>
            {changeSinceAssessment > 0
              ? `You now have ${changeSinceAssessment} more. It counts from next month.`
              : `You now have ${Math.abs(changeSinceAssessment)} fewer. This month is not affected.`}
          </Text>
        </View>
      )}

      {earned.length === 0 ? (
        <Text variant="small" color="textSecondary" style={{ marginTop: 6 }}>
          Keep a tree active and its benefits begin next month.
        </Text>
      ) : (
        earned.map((b: any) => {
          /* Only a live benefit opens. Tapping a row that has no delivery
             route yet would promise a next step that does not exist. */
          const openable = Boolean(b.live && onSelect);
          const Row: any = openable ? TouchableOpacity : View;
          return (
            <Row
              key={b.id}
              style={styles.row}
              {...(openable ? { onPress: () => onSelect!(b), activeOpacity: 0.6 } : {})}
            >
              <View style={[styles.tick, !b.live && styles.tickPending]}>
                <Ionicons
                  name={b.live ? 'checkmark' : 'time-outline'}
                  size={15}
                  color={b.live ? '#166534' : '#8a5a12'}
                />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text variant="cardInfo" weight="bold">
                  {b.amount !== null
                    ? `${b.amount} ${b.id === 'rainbow' ? CURRENCY_NAME : b.unit}`
                    : b.label}
                </Text>
                <Text variant="small" color="textSecondary">
                  {b.amount !== null && b.id === 'rainbow' ? 'each month' : b.amount !== null ? b.label : b.unit}
                  {b.place ? ` · ${b.place}` : ''}
                  {/* Said plainly. A household told it has earned something that
                      has no delivery route yet will go looking for it. */}
                  {!b.live ? ' · not yet being paid out' : ''}
                </Text>
              </View>
              {openable && (
                <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
              )}
            </Row>
          );
        })
      )}

    </View>
  );
}

const styles = StyleSheet.create({
  headRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline',
    marginBottom: 10,
  },
  changeNote: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#FDF1E0', borderRadius: theme.borderRadius.md,
    padding: 10, marginBottom: 10,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  tick: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: '#DCFCE7',
    alignItems: 'center', justifyContent: 'center',
  },
  tickPending: { backgroundColor: '#FDF1E0' },
});
