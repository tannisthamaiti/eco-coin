import React from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../components/Text';
import { colors, theme } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { TokenBenefits } from '../../../components/TokenBenefits';
import { useMyTokens } from '../../../hooks/useEvents';
import { CURRENCY_NAME } from '../../../constants/currency';

/**
 * Benefits, on their own tab.
 *
 * It used to sit halfway down the wallet, under the transactions header, which
 * meant the one screen answering "what do I actually get for keeping this tree
 * alive" was reachable only by scrolling past a balance and a ledger. For a
 * household that reads little English, a tab with an icon is a far shorter
 * path than a scroll position.
 *
 * The tab shows two things and keeps them apart: what this month's count has
 * already earned, and what the next step up the ladder needs. The second half
 * is the reason to plant again, so it is not hidden behind the first.
 */
function BenefitsContent() {
  const { data, isLoading, refetch, isRefetching } = useMyTokens();
  const ent = (data as any)?.data?.entitlement;
  const locked = ((ent?.benefits ?? []) as any[])
    .filter((b) => !b.earned)
    .sort((a, b) => a.shortfall - b.shortfall);

  if (isLoading) {
    return (
      <View style={styles.centre}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.body}
      refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={refetch} />}
    >
      <Text variant="heading" style={styles.title}>Your benefits</Text>
      <Text variant="small" color="textSecondary" style={styles.subtitle}>
        What your active trees give you this month.
      </Text>

      <View style={styles.card}>
        <TokenBenefits />
      </View>

      {locked.length > 0 && (
        <>
          <Text variant="heading" style={styles.sectionTitle}>What comes next</Text>
          <View style={styles.card}>
            {locked.map((b, i) => (
              <View key={b.id} style={[styles.row, i === locked.length - 1 && styles.rowLast]}>
                <View style={styles.lockCircle}>
                  <Ionicons name="lock-closed-outline" size={15} color={colors.textSecondary} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text variant="cardInfo" weight="bold">
                    {b.id === 'rainbow' ? `${CURRENCY_NAME} each month` : b.label}
                  </Text>
                  <Text variant="small" color="textSecondary">
                    {/* The number a household can act on, said first. */}
                    {b.shortfall} more active {b.shortfall === 1 ? 'tree' : 'trees'}
                    {b.place ? ` · ${b.place}` : ''}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}

      <View style={styles.note}>
        <Ionicons name="information-circle-outline" size={18} color={colors.textSecondary} />
        <Text variant="small" color="textSecondary" style={{ flex: 1 }}>
          {/* Stated here rather than only in the card above, because the rule
              is the single most common source of "but I have six trees" calls. */}
          Your trees are counted once a month, on the first day. A tree that goes
          inactive after that day does not change this month, it changes the next one.
        </Text>
      </View>
    </ScrollView>
  );
}

export default function BenefitsScreen() {
  return (
    <ProfileGate>
      <SafeAreaView style={styles.container}>
        <BenefitsContent />
      </SafeAreaView>
    </ProfileGate>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: 20, paddingBottom: 40 },
  title: { fontSize: 24 },
  subtitle: { marginTop: 4, marginBottom: 18 },
  sectionTitle: { fontSize: 20, marginTop: 26, marginBottom: 12 },
  card: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
  },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  rowLast: { borderBottomWidth: 0, paddingBottom: 0 },
  lockCircle: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  note: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start',
    marginTop: 22, padding: 12,
    backgroundColor: colors.surface, borderRadius: theme.borderRadius.md,
  },
});
