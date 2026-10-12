import React, { useEffect, useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RecitationAttemptDto } from '@repo/shared';
import { Text } from '../../../components/Text';
import { colors } from '../../../styles/theme';
import { ProfileGate } from '../../../components/ProfileGate';
import { RecitationRecorder } from '../../../components/RecitationRecorder';
import { recitationApi } from '../../../api/recitation.api';
import { uploadVideo } from '../../../utils/upload-video';

type Uploaded = Record<string, string>; // stanza id -> R2 key

/** Uploaded clip keys survive the app being closed halfway through a recitation. */
const storageKey = (attemptId: string) => `recitation:${attemptId}`;

/**
 * Paani Baawni recitation.
 *
 * The server picks a random set of stanzas. Each is recorded on its own, with
 * its lines on screen, and uploaded straight away, so a dropped connection
 * loses one stanza, not the lot. When all are up, one tap sends them, and the
 * result comes back within a day: the checking runs on the server overnight.
 *
 * Words are shown in Hindi and English, and every state has its own icon and
 * colour, so the screen can be followed without reading English.
 */
export default function RecitationScreen() {
  const queryClient = useQueryClient();
  const mine = useQuery({ queryKey: ['recitations', 'mine'], queryFn: recitationApi.mine });
  const latest = mine.data?.[0];

  const [uploaded, setUploaded] = useState<Uploaded>({});
  const [recordingFor, setRecordingFor] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ stanza: string; fraction: number } | null>(null);

  useEffect(() => {
    if (latest?.status !== 'recording') return;
    AsyncStorage.getItem(storageKey(latest.id))
      .then((saved) => setUploaded(saved ? JSON.parse(saved) : {}))
      .catch(() => setUploaded({}));
  }, [latest?.id, latest?.status]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['recitations', 'mine'] });

  const start = useMutation({
    mutationFn: recitationApi.start,
    onSuccess: refresh,
    onError: (e: Error) => Alert.alert('Error', e.message),
  });

  const submit = useMutation({
    mutationFn: (attempt: RecitationAttemptDto) =>
      recitationApi.submit(attempt.id, {
        clips: attempt.stanzas.map((s) => ({ stanza: s.id, key: uploaded[s.id]! })),
      }),
    onSuccess: async (attempt) => {
      await AsyncStorage.removeItem(storageKey(attempt.id)).catch(() => undefined);
      refresh();
    },
    onError: (e: Error) => Alert.alert('भेजा नहीं गया / Not sent', e.message),
  });

  const onRecorded = async (attempt: RecitationAttemptDto, stanza: string, uri: string) => {
    setProgress({ stanza, fraction: 0 });
    try {
      const { key } = await uploadVideo(uri, (fraction) => setProgress({ stanza, fraction }));
      const next = { ...uploaded, [stanza]: key };
      setUploaded(next);
      await AsyncStorage.setItem(storageKey(attempt.id), JSON.stringify(next)).catch(() => undefined);
    } catch (e: any) {
      Alert.alert('अपलोड नहीं हुआ / Upload failed', e?.message || 'Please record this stanza again.');
    } finally {
      setProgress(null);
    }
  };

  const recordingStanza = latest?.stanzas.find((s) => s.id === recordingFor);

  return (
    <ProfileGate>
      <SafeAreaView style={styles.safe} edges={['top']}>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <Ionicons name="water" size={32} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text variant="heading">पानी बावनी</Text>
              <Text variant="small" color="textSecondary">Paani Baawni recitation</Text>
            </View>
          </View>

          {mine.isLoading ? (
            <ActivityIndicator color={colors.primary} style={{ marginTop: 40 }} />
          ) : !latest || ['failed', 'approved', 'rejected'].includes(latest.status) ? (
            <>
              {latest && <StatusCard attempt={latest} />}
              <BigButton
                icon="mic"
                label={latest ? 'फिर से शुरू करें / Start again' : 'शुरू करें / Start'}
                busy={start.isPending}
                onPress={() => start.mutate()}
              />
            </>
          ) : latest.status === 'recording' ? (
            <>
              <Text variant="paragraph" style={styles.hint}>
                हर पद रिकॉर्ड करें, फिर भेजें।{'\n'}Record each stanza, then send.
              </Text>
              {latest.stanzas.map((s, i) => {
                const done = !!uploaded[s.id];
                const sending = progress?.stanza === s.id;
                return (
                  <TouchableOpacity
                    key={s.id}
                    style={[styles.stanza, done && styles.stanzaDone]}
                    disabled={!!progress}
                    onPress={() => setRecordingFor(s.id)}
                  >
                    <View style={[styles.badge, { backgroundColor: done ? colors.success : colors.primary }]}>
                      <Text weight="bold" style={{ color: colors.white }}>{i + 1}</Text>
                    </View>
                    <Text variant="paragraph" numberOfLines={1} style={{ flex: 1 }}>
                      {s.lines[0]}
                    </Text>
                    {sending ? (
                      <Text variant="small" weight="bold" color="primary">
                        {Math.round(progress!.fraction * 100)}%
                      </Text>
                    ) : (
                      <Ionicons
                        name={done ? 'checkmark-circle' : 'mic-circle-outline'}
                        size={32}
                        color={done ? colors.success : colors.primary}
                      />
                    )}
                  </TouchableOpacity>
                );
              })}
              <BigButton
                icon="send"
                label="भेजें / Send"
                busy={submit.isPending}
                disabled={!!progress || latest.stanzas.some((s) => !uploaded[s.id])}
                onPress={() => submit.mutate(latest)}
              />
            </>
          ) : (
            <StatusCard attempt={latest} />
          )}
        </ScrollView>

        {latest && recordingStanza && (
          <RecitationRecorder
            visible
            lines={recordingStanza.lines}
            onClose={() => setRecordingFor(null)}
            onRecorded={(uri) => onRecorded(latest, recordingStanza.id, uri)}
          />
        )}
      </SafeAreaView>
    </ProfileGate>
  );
}

const STATUS: Record<string, { icon: keyof typeof Ionicons.glyphMap; color: string; hi: string; en: string }> = {
  queued: { icon: 'time-outline', color: colors.warning, hi: 'भेज दिया। 24 घंटे में परिणाम।', en: 'Sent. Result within 24 hours.' },
  processing: { icon: 'time-outline', color: colors.warning, hi: 'जाँच हो रही है।', en: 'Being checked.' },
  passed: { icon: 'checkmark-done-outline', color: colors.success, hi: 'सही मिला। अधिकारी की मंज़ूरी बाकी।', en: 'Matched. Waiting for an officer to approve.' },
  review: { icon: 'eye-outline', color: colors.warning, hi: 'अधिकारी सुनकर तय करेंगे।', en: 'An officer will listen and decide.' },
  failed: { icon: 'close-circle-outline', color: colors.error, hi: 'कुछ पद नहीं मिले। फिर से करें।', en: 'Some stanzas did not match. Please try again.' },
  approved: { icon: 'gift-outline', color: colors.success, hi: 'मंज़ूर! इनाम आपके वॉलेट में।', en: 'Approved! The reward is in your wallet.' },
  rejected: { icon: 'close-circle-outline', color: colors.error, hi: 'मंज़ूर नहीं हुआ।', en: 'Not approved.' },
};

function StatusCard({ attempt }: { attempt: RecitationAttemptDto }) {
  const s = STATUS[attempt.status] ?? STATUS.queued!;
  const failed = attempt.results.filter((r) => r.outcome === 'fail');
  return (
    <View style={[styles.card, { borderColor: s.color }]}>
      <Ionicons name={s.icon} size={56} color={s.color} />
      <Text variant="subheading" weight="bold" style={{ textAlign: 'center' }}>{s.hi}</Text>
      <Text variant="paragraph" color="textSecondary" style={{ textAlign: 'center' }}>{s.en}</Text>
      {attempt.status === 'approved' && (
        <Text variant="heading" style={{ color: colors.success }}>+{attempt.reward}</Text>
      )}
      {attempt.status === 'failed' && failed.length > 0 && (
        <Text variant="small" color="textSecondary" style={{ textAlign: 'center' }}>
          {failed.map((r) => attempt.stanzas.findIndex((x) => x.id === r.stanza) + 1).join(', ')}
        </Text>
      )}
      {attempt.reason ? <Text variant="small" color="textSecondary">{attempt.reason}</Text> : null}
    </View>
  );
}

function BigButton({
  icon, label, onPress, busy, disabled,
}: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; busy?: boolean; disabled?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.bigButton, (disabled || busy) && { opacity: 0.5 }]}
      onPress={onPress}
      disabled={disabled || busy}
    >
      {busy ? <ActivityIndicator color={colors.white} /> : <Ionicons name={icon} size={28} color={colors.white} />}
      <Text variant="paragraph" weight="bold" style={{ color: colors.white }}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, gap: 12, paddingBottom: 48 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  hint: { textAlign: 'center', marginBottom: 4 },
  stanza: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 64,
    borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface,
  },
  stanzaDone: { borderColor: colors.success },
  badge: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  card: {
    alignItems: 'center', gap: 10, padding: 24, borderRadius: 20, borderWidth: 2,
    backgroundColor: colors.surface, marginTop: 8,
  },
  bigButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    backgroundColor: colors.primary, paddingVertical: 18, borderRadius: 32, marginTop: 12,
  },
});
