import React, { useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Modal, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useMyTokens } from '../hooks/useEvents';
import { useMyTransactions } from '../hooks/useWallet';
import { STATE } from './TreeTokens';
import { formatDeadline, isDueSoon } from '../utils/deadline';
import { formatCurrency } from '../constants/currency';
import type { TreeToken } from '../api/event.api';

/**
 * What needs the household's attention, derived rather than stored.
 *
 * Every item is computed from the tokens the wallet already loads: a lapsed
 * token can be recovered, and an active one has a date by which its next photo
 * is due. Nothing is written down and nothing is marked read, which means the
 * bell can never claim something is waiting when it is not -- the failure mode
 * of a stored, unsynced counter.
 *
 * The consequence, stated plainly rather than hidden: this shows STATE, not
 * events. It cannot tell a household "your photo was approved yesterday",
 * because that is a thing that happened rather than a thing that is true. That
 * needs a notifications table and a read marker, and this is deliberately not
 * a substitute for one.
 */

/** How far back a credit still counts as news worth showing in the bell. */
const CREDIT_RECENT_DAYS = 30;

type Item = {
  key: string;
  rank: number;
  icon: any;
  colour: string;
  bg: string;
  title: string;
  detail: string;
};

function buildItems(tokens: TreeToken[], windowMins: number): Item[] {
  const items: Item[] = [];

  for (const t of tokens) {
    if (t.state === 'LAPSED') {
      items.push({
        key: 'lapsed-' + t.token_code,
        rank: 0,
        icon: STATE.LAPSED.icon,
        colour: STATE.LAPSED.colour,
        bg: STATE.LAPSED.bg,
        title: `${t.token_code} has lapsed`,
        detail: 'Send a new photo of this tree to bring it back.',
      });
      continue;
    }

    if (t.state === 'ACTIVE' && t.expires_at) {
      // Scaled to the upkeep window, not a fixed 14 days: on a short test
      // window every token would otherwise be "due soon" from the moment it
      // was approved, and a bell that is always lit says nothing.
      if (isDueSoon(t.expires_at, windowMins)) {
        items.push({
          key: 'due-' + t.token_code,
          rank: 1,
          icon: 'alert-circle',
          colour: STATE.LAPSED.colour,
          bg: STATE.LAPSED.bg,
          title: `${t.token_code} needs a photo`,
          detail: `Due ${formatDeadline(t.expires_at)}.`,
        });
      }
      continue;
    }

    if (t.state === 'PENDING') {
      items.push({
        key: 'pending-' + t.token_code,
        rank: 2,
        icon: STATE.PENDING.icon,
        colour: STATE.PENDING.colour,
        bg: STATE.PENDING.bg,
        title: `${t.token_code} is waiting`,
        detail: STATE.PENDING.hint + '.',
      });
    }
  }

  // Soonest problem first: lapsed, then due-soon, then waiting.
  return items.sort((a, b) => a.rank - b.rank);
}

/**
 * Coins credited in the ledger, shown as news.
 *
 * This is the one genuinely EVENT-shaped thing the bell can carry without a new
 * table, because a transaction row already records when it happened. A credit
 * inside the last month is what a household most wants the bell to tell them:
 * "your photo was accepted and you were paid".
 *
 * PENDING counts. The status tracks whether the coins reached the blockchain,
 * not whether they were earned -- an officer approved them either way, and with
 * no wallet linked every credit sits at PENDING forever. Hiding those is
 * precisely the bug that made the wallet read zero.
 */
function buildCreditItems(txs: any[]): Item[] {
  const cutoff = Date.now() - CREDIT_RECENT_DAYS * 86400000;

  return txs
    .filter(
      (t) =>
        t?.type === 'CREDIT' &&
        t?.status !== 'FAILED' &&
        new Date(t.createdAt).getTime() >= cutoff,
    )
    .map((t) => ({
      key: 'credit-' + t.id,
      rank: -1, // Good news sits above the chores.
      icon: 'add-circle' as any,
      colour: STATE.ACTIVE.colour,
      bg: STATE.ACTIVE.bg,
      title: `You received ${formatCurrency(t.amount)}`,
      detail:
        `Approved on ${new Date(t.createdAt).toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
        })}` + (t.status === 'PENDING' ? ' · not yet on the blockchain' : ''),
    }));
}

export function NotificationsBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data } = useMyTokens();
  const { data: txData } = useMyTransactions({}, true);

  const items = useMemo(() => {
    const txs = txData?.pages?.flatMap((p: any) => p.data) ?? [];
    // The server owns the upkeep window; falling back to 90 days here would
    // make the app disagree with the rule it is actually being judged by.
    const windowMins = data?.data?.windowMins ?? 129600;
    // Credits first (rank -1), then lapsed, due-soon, waiting.
    return [
      ...buildCreditItems(txs),
      ...buildItems(data?.data?.tokens ?? [], windowMins),
    ].sort((a, b) => a.rank - b.rank);
  }, [data, txData]);

  return (
    <>
      <TouchableOpacity
        style={styles.bell}
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={
          items.length ? `Notifications, ${items.length} needing attention` : 'Notifications'
        }
      >
        <Ionicons name="notifications-outline" size={22} color={colors.text} />
        {/* A count, not a bare dot: "3 trees need a photo" is actionable in a
            way that "something is wrong" is not. */}
        {items.length > 0 && (
          <View style={styles.badge}>
            <Text variant="small" style={styles.badgeText}>
              {items.length > 9 ? '9+' : items.length}
            </Text>
          </View>
        )}
      </TouchableOpacity>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text variant="subheading" color="text">Updates</Text>
              <TouchableOpacity onPress={() => setOpen(false)} accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {items.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="checkmark-circle-outline" size={30} color="#16A34A" />
                <Text variant="paragraph" color="textSecondary" style={{ marginTop: 8, textAlign: 'center' }}>
                  Nothing new. No tree needs a photo right now.
                </Text>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 380 }}>
                {items.map((i) => (
                  <View key={i.key} style={styles.row}>
                    <View style={[styles.rowIcon, { backgroundColor: i.bg }]}>
                      <Ionicons name={i.icon} size={18} color={i.colour} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text variant="cardInfo" weight="bold">{i.title}</Text>
                      <Text variant="small" color="textSecondary">{i.detail}</Text>
                    </View>
                  </View>
                ))}
              </ScrollView>
            )}

            <TouchableOpacity
              style={styles.cta}
              onPress={() => { setOpen(false); router.push('/(main)/(shared)/wallet'); }}
            >
              <Text variant="paragraph" weight="bold" color="white">
                See my trees
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  bell: { padding: 8, marginLeft: 4 },
  badge: {
    position: 'absolute', top: 2, right: 2,
    minWidth: 17, height: 17, borderRadius: 9, paddingHorizontal: 4,
    backgroundColor: '#DC2626', alignItems: 'center', justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800', lineHeight: 13 },

  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.white,
    borderTopLeftRadius: 18, borderTopRightRadius: 18,
    padding: theme.spacing.lg, paddingBottom: theme.spacing.xl,
  },
  sheetHeader: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: theme.spacing.md,
  },
  empty: { alignItems: 'center', paddingVertical: theme.spacing.xl },
  row: {
    flexDirection: 'row', gap: 12, alignItems: 'center',
    paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border,
  },
  rowIcon: {
    width: 34, height: 34, borderRadius: theme.borderRadius.full,
    alignItems: 'center', justifyContent: 'center',
  },
  cta: {
    backgroundColor: colors.primary, borderRadius: 12, paddingVertical: 14,
    alignItems: 'center', marginTop: theme.spacing.md,
  },
});
