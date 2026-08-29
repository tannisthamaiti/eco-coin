import React, { useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, Modal, ScrollView } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useMyTokens } from '../hooks/useEvents';
import { STATE } from './TreeTokens';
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

/** Inside this many days, a token is close enough to lapsing to say so. */
const DUE_SOON_DAYS = 14;

type Item = {
  key: string;
  rank: number;
  icon: any;
  colour: string;
  bg: string;
  title: string;
  detail: string;
};

function buildItems(tokens: TreeToken[]): Item[] {
  const items: Item[] = [];
  const now = Date.now();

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
      const days = Math.ceil((new Date(t.expires_at).getTime() - now) / 86400000);
      if (days <= DUE_SOON_DAYS) {
        items.push({
          key: 'due-' + t.token_code,
          rank: 1,
          icon: 'alert-circle',
          colour: STATE.LAPSED.colour,
          bg: STATE.LAPSED.bg,
          title: `${t.token_code} needs a photo`,
          detail:
            days <= 0
              ? 'Due now.'
              : `Due in ${days} day${days === 1 ? '' : 's'}, by ${new Date(
                  t.expires_at,
                ).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}.`,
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

export function NotificationsBell() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const { data } = useMyTokens();

  const items = useMemo(() => buildItems(data?.data?.tokens ?? []), [data]);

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
              <Text variant="subheading" color="text">What needs attention</Text>
              <TouchableOpacity onPress={() => setOpen(false)} accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {items.length === 0 ? (
              <View style={styles.empty}>
                <Ionicons name="checkmark-circle-outline" size={30} color="#16A34A" />
                <Text variant="paragraph" color="textSecondary" style={{ marginTop: 8, textAlign: 'center' }}>
                  Nothing needs a photo right now.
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
