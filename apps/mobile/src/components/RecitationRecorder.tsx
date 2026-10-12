import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ActivityIndicator, Alert, ScrollView } from 'react-native';
import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { RECITATION_CLIP_SECONDS } from '@repo/shared';
import { Text } from './Text';
import { colors } from '../styles/theme';
import { VIDEO_BITRATE } from './VideoRecorder30s';

const MIN_SECONDS = 3;

/**
 * Records one stanza of Paani Baawni: front camera, WITH sound.
 *
 * Unlike VideoRecorder30s this one has a stop button and sound. The check is
 * done on the voice, so sound is the point; and a stanza takes as long as the
 * person takes, so they stop when they finish. It stops by itself at
 * RECITATION_CLIP_SECONDS so a forgotten recording cannot grow large.
 *
 * The stanza's lines stay on screen while recording, so nobody has to
 * remember them.
 */
export function RecitationRecorder({
  visible,
  lines,
  onClose,
  onRecorded,
}: {
  visible: boolean;
  lines: string[];
  onClose: () => void;
  onRecorded: (uri: string) => void;
}) {
  const [camera, requestCamera] = useCameraPermissions();
  const [mic, requestMic] = useMicrophonePermissions();
  const cameraRef = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const cancelled = useRef(false);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimer = () => {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
  };

  useEffect(() => {
    if (!visible) {
      stopTimer();
      setRecording(false);
      setReady(false);
      setElapsed(0);
    }
  }, [visible]);

  useEffect(() => stopTimer, []);

  const granted = !!camera?.granted && !!mic?.granted;

  const start = async () => {
    if (!cameraRef.current || recording || !ready) return;
    cancelled.current = false;
    setRecording(true);
    const startedAt = Date.now();
    timer.current = setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 250);
    try {
      const result = await cameraRef.current.recordAsync({ maxDuration: RECITATION_CLIP_SECONDS, codec: 'avc1' });
      stopTimer();
      setRecording(false);
      if (cancelled.current) return;
      if (!result?.uri || (Date.now() - startedAt) / 1000 < MIN_SECONDS) {
        Alert.alert('बहुत छोटा / Too short', 'पूरा पद बोलें। Please recite the whole stanza.');
        return;
      }
      onRecorded(result.uri);
      onClose();
    } catch (err: any) {
      stopTimer();
      setRecording(false);
      if (!cancelled.current) Alert.alert('Video error', err?.message || 'Could not record the video.');
    }
  };

  const stop = () => cameraRef.current?.stopRecording();

  const cancel = () => {
    if (recording) {
      cancelled.current = true;
      cameraRef.current?.stopRecording();
    }
    onClose();
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={cancel}>
      <View style={styles.root}>
        {!camera || !mic ? (
          <View style={styles.centre}>
            <ActivityIndicator color={colors.white} />
          </View>
        ) : !granted ? (
          <View style={styles.centre}>
            <View style={{ flexDirection: 'row', gap: 16 }}>
              <Ionicons name="videocam-outline" size={48} color={colors.white} />
              <Ionicons name="mic-outline" size={48} color={colors.white} />
            </View>
            <Text variant="paragraph" style={styles.light}>
              कैमरा और माइक चाहिए।{'\n'}The camera and microphone are needed.
            </Text>
            <TouchableOpacity
              style={styles.allow}
              onPress={async () => {
                if (!camera.granted) await requestCamera();
                if (!mic.granted) await requestMic();
              }}
            >
              <Ionicons name="checkmark" size={22} color={colors.primary} />
              <Text variant="paragraph" weight="bold" style={{ color: colors.primary }}>
                अनुमति दें / Allow
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            mode="video"
            facing="front"
            videoQuality="480p"
            videoBitrate={VIDEO_BITRATE}
            onCameraReady={() => setReady(true)}
          />
        )}

        <View style={styles.topBar}>
          <TouchableOpacity onPress={cancel} style={styles.roundButton} hitSlop={12}>
            <Ionicons name="close" size={28} color={colors.white} />
          </TouchableOpacity>
          {recording && (
            <View style={styles.recPill}>
              <View style={styles.recDot} />
              <Text variant="paragraph" weight="bold" style={styles.light}>
                {elapsed}s
              </Text>
            </View>
          )}
        </View>

        {granted && (
          <ScrollView style={styles.lyrics} contentContainerStyle={{ padding: 16 }}>
            {lines.map((line, i) => (
              <Text key={i} variant="paragraph" weight="bold" style={styles.lyricLine}>
                {line}
              </Text>
            ))}
          </ScrollView>
        )}

        {granted && (
          <View style={styles.bottom}>
            {recording ? (
              <TouchableOpacity style={styles.stopButton} onPress={stop} accessibilityLabel="Stop recording">
                <Ionicons name="stop" size={34} color={colors.white} />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.recordButton, !ready && { opacity: 0.4 }]}
                onPress={start}
                disabled={!ready}
                accessibilityLabel="Start recording this stanza"
              >
                <Ionicons name="mic" size={34} color={colors.white} />
              </TouchableOpacity>
            )}
            <Text variant="small" style={[styles.light, { marginTop: 10 }]}>
              {recording ? 'पूरा होने पर रोकें / Stop when you finish' : 'दबाएँ और पढ़ें / Press and recite'}
            </Text>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  light: { color: colors.white, textAlign: 'center' },
  allow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: colors.white, paddingVertical: 12, paddingHorizontal: 20, borderRadius: 28,
  },
  topBar: {
    position: 'absolute', top: 44, left: 16, right: 16,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
  },
  roundButton: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center', justifyContent: 'center',
  },
  recPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16,
  },
  recDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#EF4444' },
  lyrics: {
    position: 'absolute', top: 104, left: 16, right: 16, maxHeight: 260,
    backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 16,
  },
  lyricLine: { color: colors.white, fontSize: 20, lineHeight: 32, textAlign: 'center' },
  bottom: { position: 'absolute', bottom: 48, left: 0, right: 0, alignItems: 'center' },
  recordButton: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: '#EF4444',
    alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.white,
  },
  stopButton: {
    width: 84, height: 84, borderRadius: 16, backgroundColor: '#EF4444',
    alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.white,
  },
});
