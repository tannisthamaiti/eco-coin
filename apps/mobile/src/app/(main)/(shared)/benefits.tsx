import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, RefreshControl, ActivityIndicator, TouchableOpacity, Modal } from 'react-native';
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
/**
 * How a live benefit actually reaches a household.
 *
 * Kept on the phone rather than in the shared package because it is screen
 * copy, not policy. The Trust decides thresholds and amounts, this only
 * describes the walk to the counter.
 */
const CLAIM_STEPS: Record<string, { heading: string; steps: string[] }> = {
  electricity: {
    heading: 'Free units on your electricity bill',
    steps: [
      'Each active tree earns 5 free units every month, counted on the first of the month.',
      'The units are applied to the electricity connection registered against your account, they are not paid through this app.',
      'Quote your account number at the electricity office if you are asked which scheme the units come from.',
      'Photograph each tree before its date runs out. A tree that goes inactive stops earning from the next month.',
    ],
  },
};

/**
 * The one benefit a household can actually walk somewhere and use, opened up.
 *
 * A tick and an amount tell a household it has earned something. They do not
 * tell it what to do next, and for the electricity units the next step happens
 * off the phone entirely, at the department. That is what this sheet is for.
 */
function BenefitSheet({ benefit, onClose }: { benefit: any | null; onClose: () => void }) {
  const claim = benefit ? CLAIM_STEPS[benefit.id] : null;
  return (
    <Modal
      visible={Boolean(benefit)}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text variant="heading" style={{ fontSize: 20, flex: 1 }}>
              {benefit?.label ?? ''}
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={12}>
              <Ionicons name="close" size={24} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {benefit?.amount !== null && benefit?.amount !== undefined && (
            <Text variant="cardInfo" weight="bold" style={styles.sheetAmount}>
              {benefit.amount} {benefit.id === 'rainbow' ? CURRENCY_NAME : benefit.unit}
            </Text>
          )}
          {benefit?.place ? (
            <Text variant="small" color="textSecondary" style={{ marginBottom: 14 }}>
              {benefit.place}
            </Text>
          ) : null}

          {claim ? (
            <>
              <Text variant="cardInfo" weight="bold" style={{ marginBottom: 10 }}>
                {claim.heading}
              </Text>
              {claim.steps.map((s, i) => (
                <View key={i} style={styles.stepRow}>
                  <View style={styles.stepNum}>
                    <Text variant="small" weight="bold" style={{ color: colors.primary }}>{i + 1}</Text>
                  </View>
                  <Text variant="small" style={{ flex: 1 }}>{s}</Text>
                </View>
              ))}
            </>
          ) : (
            <Text variant="small" color="textSecondary">
              This benefit is recorded against your account. The Trust will tell
              you where to collect it.
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

function BenefitsContent() {
  const { data, isLoading, refetch, isRefetching } = useMyTokens();
  const [openBenefit, setOpenBenefit] = useState<any | null>(null);
  const ent = (data as any)?.data?.entitlement;
  const activeNow = (ent?.activeAtAssessment ?? 0) + (ent?.changeSinceAssessment ?? 0);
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
        <TokenBenefits onSelect={setOpenBenefit} />
      </View>

      {locked.length > 0 && (
        <>
          <Text variant="heading" style={styles.sectionTitle}>What comes next</Text>
          <View style={styles.card}>
            {locked.map((b, i) => {
              /* A household that has the trees today, but did not have them on
                 the first, is not locked out, it is waiting. Saying "1 more
                 tree" to someone looking at their own active tree is the
                 fastest way to lose their trust in the whole screen. */
              const waiting = activeNow >= b.threshold;
              const openable = Boolean(b.live && waiting);
              const Row: any = openable ? TouchableOpacity : View;
              return (
                <Row
                  key={b.id}
                  style={[styles.row, i === locked.length - 1 && styles.rowLast]}
                  {...(openable ? { onPress: () => setOpenBenefit(b), activeOpacity: 0.6 } : {})}
                >
                  <View style={[styles.lockCircle, waiting && styles.waitCircle]}>
                    <Ionicons
                      name={waiting ? 'time-outline' : 'lock-closed-outline'}
                      size={15}
                      color={waiting ? '#8a5a12' : colors.textSecondary}
                    />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text variant="cardInfo" weight="bold">
                      {b.id === 'rainbow' ? `${CURRENCY_NAME} each month` : b.label}
                    </Text>
                    <Text variant="small" color="textSecondary">
                      {/* The number a household can act on, said first. */}
                      {waiting
                        ? 'You have enough trees, it starts on the first of next month'
                        : `${b.shortfall} more active ${b.shortfall === 1 ? 'tree' : 'trees'}`}
                      {b.place ? ` · ${b.place}` : ''}
                    </Text>
                  </View>
                  {openable && (
                    <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
                  )}
                </Row>
              );
            })}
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

      <BenefitSheet benefit={openBenefit} onClose={() => setOpenBenefit(null)} />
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
  waitCircle: { backgroundColor: '#FDF1E0' },
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: theme.borderRadius.xl,
    borderTopRightRadius: theme.borderRadius.xl,
    padding: 20, paddingBottom: 34,
  },
  sheetHead: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 6,
  },
  sheetAmount: { marginTop: 2 },
  stepRow: {
    flexDirection: 'row', gap: 10, alignItems: 'flex-start', marginBottom: 12,
  },
  stepNum: {
    width: 22, height: 22, borderRadius: 11, backgroundColor: colors.surface,
    alignItems: 'center', justifyContent: 'center',
  },
  note: {
    flexDirection: 'row', gap: 8, alignItems: 'flex-start',
    marginTop: 22, padding: 12,
    backgroundColor: colors.surface, borderRadius: theme.borderRadius.md,
  },
});
