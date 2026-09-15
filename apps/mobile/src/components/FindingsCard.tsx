import React from 'react';
import { View, StyleSheet, Image, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { RoundCheckReport } from '@repo/shared';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';
import { useRoundChecks } from '../hooks/useEvents';

type Check = RoundCheckReport['checks'][number];

/**
 * What the verification checks found for one round, beside it on the
 * reviewer's screen.
 *
 * WORDED AS OBSERVATION, NOT ACCUSATION. None of these checks is proof. Two
 * saplings in one yard look alike, a model can misread a photo, a video can be
 * short because a phone misbehaved. The card says what was measured and leaves
 * the decision with the officer.
 *
 * It keeps four states apart, because running them together is how an
 * unchecked submission reads as a clean one: passed, flagged, not run (skipped
 * or broken), and no checks for this activity at all.
 */
export function FindingsCard({ roundId }: { roundId: string }) {
  const { data, isLoading, isError } = useRoundChecks(roundId);

  if (isLoading) {
    return <Line icon="hourglass-outline" color={colors.textSecondary} text="Running checks…" />;
  }
  if (isError) {
    return (
      <Line
        icon="alert-circle-outline"
        color={colors.warning}
        text="Could not run the checks. Nothing is known about this submission from them."
      />
    );
  }

  const report = data?.data;
  if (!report?.recorded) {
    return <Line icon="hourglass-outline" color={colors.textSecondary} text="This submission is still being processed." />;
  }
  if (report.checks.length === 0) {
    return <Line icon="help-circle-outline" color={colors.textSecondary} text="No checks are set for this activity." />;
  }

  // What the identification named, first and plainly. It is one row among
  // several below and on a phone it scrolls out of sight, and "what is this
  // plant" is the first question an officer asks.
  const identified = report.checks.find((c) => c.checkId === 'vision.identify')?.finding?.data as any;
  const topLabel = Array.isArray(identified?.labels) ? identified.labels[0] : null;
  const identifiedName: string | null = topLabel?.name
    ? topLabel.scientificName && !String(topLabel.name).includes(topLabel.scientificName)
      ? `${topLabel.name} (${topLabel.scientificName})`
      : topLabel.name
    : null;

  const flagged = report.checks.filter((c) => c.finding?.outcome === 'fail').length;
  const notRun = report.checks.filter(
    (c) => !c.finding || c.finding.outcome === 'skipped' || c.finding.outcome === 'error',
  ).length;

  return (
    <View style={[styles.box, flagged > 0 && styles.boxFlagged]}>
      <View style={styles.header}>
        <Ionicons
          name={flagged > 0 ? 'flag-outline' : 'shield-checkmark-outline'}
          size={14}
          color={flagged > 0 ? colors.warning : colors.success}
        />
        <Text variant="small" style={styles.headerText}>
          {report.running ? 'Checks still running · ' : ''}
          {flagged > 0 ? `${flagged} flagged` : report.running ? 'nothing flagged yet' : 'Nothing flagged'}
          {!report.running && notRun > 0 ? ` · ${notRun} not run` : ''}
        </Text>
      </View>

      {identifiedName && (
        <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginBottom: 6 }}>
          <Ionicons name="eye-outline" size={14} color={colors.text} style={{ marginTop: 1 }} />
          <Text variant="small" style={{ flex: 1, fontSize: 12, color: colors.text }}>
            <Text style={{ fontWeight: '700' }}>Looks like: </Text>
            {identifiedName}
          </Text>
        </View>
      )}

      {report.checks.map((check) => (
        <CheckRow key={check.checkId} check={check} />
      ))}

      {flagged > 0 && (
        <Text variant="small" color="textSecondary" style={styles.caveat}>
          A flag is not proof. It is here to help you decide.
        </Text>
      )}
    </View>
  );
}

function iconFor(check: Check): { name: keyof typeof Ionicons.glyphMap; color: string } {
  switch (check.finding?.outcome) {
    case 'pass':
      return { name: 'checkmark-circle-outline', color: colors.success };
    case 'fail':
      return check.onFail === 'block'
        ? { name: 'close-circle-outline', color: colors.error }
        : { name: 'alert-circle-outline', color: colors.warning };
    case 'error':
      return { name: 'warning-outline', color: colors.textSecondary };
    case 'skipped':
      return { name: 'remove-circle-outline', color: colors.textSecondary };
    default:
      return { name: 'hourglass-outline', color: colors.textSecondary };
  }
}

function relationLabel(c: any): string {
  if (c.relation === 'same-claim') return 'Earlier round of this claim';
  if (c.relation === 'same-household') return 'Another claim, same household';
  return `${c.userName || 'Another household'}${c.accountId ? ` · ${c.accountId}` : ''}`;
}

function measuredFacts(c: any): string {
  const facts: string[] = [];
  if (typeof c.daysApart === 'number') facts.push(`${c.daysApart} days apart`);
  if (typeof c.metresApart === 'number') facts.push(`${c.metresApart} m away`);
  if (typeof c.hashDistance === 'number') {
    facts.push(c.hashDistance === 0 ? 'identical image' : `${c.hashDistance}/64 bits differ`);
  }
  return facts.join(' · ');
}

function CheckRow({ check }: { check: Check }) {
  const finding = check.finding;
  const icon = iconFor(check);
  const data = (finding?.data ?? {}) as Record<string, any>;
  const frames: string[] = Array.isArray(data.frameUrls) ? data.frameUrls : [];
  const comparisons: any[] = Array.isArray(data.comparisons) ? data.comparisons : [];

  return (
    <View style={styles.check}>
      <View style={styles.checkHead}>
        <Ionicons name={icon.name} size={15} color={icon.color} style={{ marginTop: 1 }} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="small" style={styles.checkLabel}>{check.label}</Text>
          <Text variant="small" color="textSecondary" style={styles.detail}>
            {finding?.detail ?? 'Not run yet.'}
          </Text>
        </View>
      </View>

      {/* Stills the video check saved, so the reviewer can see the video's
          content without leaving the thread. */}
      {frames.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.frames}>
          {frames.map((url) => (
            <Image key={url} source={{ uri: url }} style={styles.frame} resizeMode="cover" />
          ))}
        </ScrollView>
      )}

      {comparisons.map((c) => (
        <View key={c.roundId} style={styles.match}>
          {c.photoUrl ? (
            <Image source={{ uri: c.photoUrl }} style={styles.thumb} resizeMode="cover" />
          ) : (
            <View style={[styles.thumb, styles.thumbBlank]}>
              <Ionicons name="image-outline" size={16} color={colors.textSecondary} />
            </View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text variant="small" style={styles.who}>{relationLabel(c)}</Text>
            {measuredFacts(c) ? (
              <Text variant="small" color="textSecondary" style={styles.detail}>{measuredFacts(c)}</Text>
            ) : null}
            {c.reason ? (
              <Text variant="small" color="textSecondary" style={styles.detail}>{c.reason}</Text>
            ) : c.error ? (
              <Text variant="small" color="textSecondary" style={styles.detail}>Not compared: {c.error}</Text>
            ) : null}
            {c.concern ? <Text variant="small" style={styles.concern}>{c.concern}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

function Line({ icon, color, text }: { icon: keyof typeof Ionicons.glyphMap; color: string; text: string }) {
  return (
    <View style={styles.line}>
      <Ionicons name={icon} size={13} color={color} />
      <Text variant="small" color="textSecondary" style={styles.lineText}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  lineText: { fontSize: 11, flex: 1 },
  box: {
    marginTop: 8,
    borderRadius: theme.borderRadius.md,
    backgroundColor: 'rgba(15, 71, 212, 0.04)',
    borderWidth: 1,
    borderColor: colors.border,
    padding: 8,
  },
  boxFlagged: { backgroundColor: 'rgba(245, 158, 11, 0.08)', borderColor: 'rgba(245, 158, 11, 0.4)' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 },
  headerText: { fontSize: 11, fontWeight: '700', color: colors.text },
  check: { paddingVertical: 5, borderTopWidth: 1, borderTopColor: colors.border },
  checkHead: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  checkLabel: { fontSize: 11, fontWeight: '700', color: colors.text },
  detail: { fontSize: 11 },
  frames: { marginTop: 6 },
  frame: { width: 64, height: 64, borderRadius: 6, marginRight: 6, backgroundColor: colors.surface },
  match: { flexDirection: 'row', gap: 8, marginTop: 6, alignItems: 'flex-start' },
  thumb: { width: 38, height: 38, borderRadius: 6, backgroundColor: colors.surface },
  thumbBlank: { alignItems: 'center', justifyContent: 'center' },
  who: { fontSize: 11, fontWeight: '700', color: colors.text },
  concern: { fontSize: 11, fontWeight: '700', color: '#92400E', marginTop: 2 },
  caveat: { fontSize: 10, fontStyle: 'italic', marginTop: 4 },
});
