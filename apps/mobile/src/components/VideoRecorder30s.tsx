import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, StyleSheet, TouchableOpacity, ActivityIndicator, Alert } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors } from '../styles/theme';

export const VIDEO_SECONDS = 30;

/** Bits per second. Why 1 Mbps: see "480p, 1 Mbps and no sound" below. */
export const VIDEO_BITRATE = 1_000_000;

/**
 * Records exactly 30 seconds, then stops by itself.
 *
 * WHY THE APP STOPS IT, NOT THE PERSON. The server measures every video and
 * flags one that is not 30 seconds. A stop button would only let someone make
 * a video that gets flagged after they have waited to upload it on a slow
 * connection. So there is cancel, no stop, and the countdown is a large number
 * rather than a sentence.
 *
 * 480p, 1 Mbps AND NO SOUND. 480p alone was not enough: with no bitrate set,
 * the first real tree video came out at 4.6 Mbps, 16.8 MB for 30 seconds. At
 * 1 Mbps it is about 3.75 MB, which a rural connection can upload and which
 * costs a quarter as much to keep. Sound adds size and a microphone permission,
 * and tells a reviewer nothing about a tree or a rubbish pile.
 *
 * Not tied to trees: any activity that asks for a 30-second video uses this.
 */
export function VideoRecorder30s({
  visible,
  onClose,
  onRecorded,
}: {
  visible: boolean;
  onClose: () => void;
  onRecorded: (uri: string) => void;
}) {
  const [permission, requestPermission] = useCameraPermissions();
  const cameraRef = useRef<CameraView>(null);
  const [ready, setReady] = useState(false);
  const [recording, setRecording] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(VIDEO_SECONDS);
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
      setSecondsLeft(VIDEO_SECONDS);
    }
  }, [visible]);

  useEffect(() => stopTimer, []);

  const start = async () => {
    if (!cameraRef.current || recording || !ready) return;
    cancelled.current = false;
    setRecording(true);
    setSecondsLeft(VIDEO_SECONDS);

    const startedAt = Date.now();
    timer.current = setInterval(() => {
      const left = VIDEO_SECONDS - Math.floor((Date.now() - startedAt) / 1000);
      setSecondsLeft(Math.max(0, left));
    }, 250);

    try {
      // iOS only applies videoBitrate when a codec is named; Android ignores this.
      const result = await cameraRef.current.recordAsync({ maxDuration: VIDEO_SECONDS, codec: 'avc1' });
      stopTimer();
      setRecording(false);
      if (cancelled.current) return;

      const elapsed = (Date.now() - startedAt) / 1000;
      if (!result?.uri || elapsed < VIDEO_SECONDS - 1) {
        Alert.alert('Video too short', 'The video needs the full 30 seconds. Please try again.');
        return;
      }
      onRecorded(result.uri);
      onClose();
    } catch (err: any) {
      stopTimer();
      setRecording(false);
      if (!cancelled.current) {
        Alert.alert('Video error', err?.message || 'Could not record the video.');
      }
    }
  };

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
        {!permission ? (
          <View style={styles.centre}>
            <ActivityIndicator color={colors.white} />
          </View>
        ) : !permission.granted ? (
          <View style={styles.centre}>
            <Ionicons name="videocam-off-outline" size={56} color={colors.white} />
            <Text variant="paragraph" style={styles.light}>
              The camera is needed to record the video.
            </Text>
            <TouchableOpacity style={styles.allow} onPress={requestPermission}>
              <Ionicons name="checkmark" size={22} color={colors.primary} />
              <Text variant="paragraph" weight="bold" style={{ color: colors.primary }}>
                Allow camera
              </Text>
            </TouchableOpacity>
          </View>
        ) : (
          <CameraView
            ref={cameraRef}
            style={StyleSheet.absoluteFill}
            mode="video"
            facing="back"
            videoQuality="480p"
            videoBitrate={VIDEO_BITRATE}
            mute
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
                REC
              </Text>
            </View>
          )}
        </View>

        {permission?.granted && (
          <View style={styles.bottom}>
            {recording ? (
              <View style={styles.countdown}>
                <Text weight="bold" style={styles.countdownText}>
                  {secondsLeft}
                </Text>
              </View>
            ) : (
              <TouchableOpacity
                style={[styles.recordButton, !ready && { opacity: 0.4 }]}
                onPress={start}
                disabled={!ready}
                accessibilityLabel="Start recording 30 seconds"
              >
                <Ionicons name="videocam" size={34} color={colors.white} />
              </TouchableOpacity>
            )}
            <Text variant="small" style={[styles.light, { marginTop: 10 }]}>
              {recording ? 'Keep moving slowly' : '30 seconds'}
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
  bottom: { position: 'absolute', bottom: 48, left: 0, right: 0, alignItems: 'center' },
  recordButton: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: '#EF4444',
    alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: colors.white,
  },
  countdown: {
    width: 96, height: 96, borderRadius: 48, backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#EF4444',
  },
  countdownText: { color: colors.white, fontSize: 40, lineHeight: 46 },
});
