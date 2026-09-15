import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, ActivityIndicator, Alert } from 'react-native';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as ImagePicker from 'expo-image-picker';
import { VideoRecorder30s, VIDEO_SECONDS } from '../VideoRecorder30s';

interface Props {
  data: Record<string, any>;
  onChange: (key: string, value: any) => void;
}

/**
 * The largest file Storage accepts. Two limits apply and both are 200 MB: the
 * video bucket's, and the Supabase project's upload limit (Storage > Settings),
 * which was 50 MB until 15 September 2026 and refused a 68.7 MB test file with
 * 413 "Payload too large". Checked before uploading, so a household is told at
 * once rather than after sending the whole file on a slow connection. Keep this
 * in step with both limits.
 */
const MAX_UPLOAD_MB = 200;

/**
 * A tree round: a 30-second video and where it was taken.
 *
 * VIDEO ONLY, NO PHOTO. A slow walk round the tree shows far more of it than
 * one still, and the verification checks take their own frames from the video
 * to identify the tree and compare it with earlier rounds. Asking for a photo
 * as well only added a step for the household.
 *
 * RECORD, OR CHOOSE FROM THE PHONE. Recording in the app stays the first
 * choice: it shows the tree as it is today. A video from the gallery is
 * accepted too, for a household that filmed the tree already. The server keeps
 * only its first 30 seconds, and the officer is shown that it came from the
 * gallery.
 */
export function TreePlantationV0_1_SubmissionForm({ data, onChange }: Props) {
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);
  const [picking, setPicking] = useState(false);

  const getLocation = async () => {
    setIsLocating(true);
    setLocationError(null);
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationError('Permission to access location was denied');
        setIsLocating(false);
        return;
      }

      let location;
      try {
        location = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      } catch (e) {
        console.warn("getCurrentPositionAsync failed, trying getLastKnownPositionAsync...", e);
        location = await Location.getLastKnownPositionAsync();
        if (!location) throw new Error("Could not fetch current or last known location.");
      }

      onChange('latitude', location.coords.latitude);
      onChange('longitude', location.coords.longitude);
    } catch (err: any) {
      console.error("GPS Fetch Error:", err);
      setLocationError(err.message || 'Failed to fetch location');
    } finally {
      setIsLocating(false);
    }
  };

  const chooseVideo = async () => {
    setPicking(true);
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'] });
      if (result.canceled || !result.assets?.[0]) return;
      const video = result.assets[0];

      // duration is in milliseconds. The server measures the file again; this
      // only saves a household an upload that could never pass.
      if (typeof video.duration === 'number' && video.duration < (VIDEO_SECONDS - 1) * 1000) {
        Alert.alert(
          'Video too short',
          `This video is ${Math.round(video.duration / 1000)} seconds. It needs at least 30 seconds.`,
        );
        return;
      }
      if (typeof video.fileSize === 'number' && video.fileSize > MAX_UPLOAD_MB * 1024 * 1024) {
        Alert.alert(
          'Video too large',
          `This video is ${Math.round(video.fileSize / (1024 * 1024))} MB. Choose one under ${MAX_UPLOAD_MB} MB, or record 30 seconds in the app.`,
        );
        return;
      }

      onChange('videoUri', video.uri);
      onChange('videoSource', 'uploaded');
    } catch (err: any) {
      Alert.alert('Video error', err?.message || 'Could not open the videos on this phone.');
    } finally {
      setPicking(false);
    }
  };

  const removeVideo = () => {
    onChange('videoUri', undefined);
    onChange('videoSource', undefined);
  };

  const fromGallery = data.videoSource === 'uploaded';

  return (
    <View style={styles.container}>
      {/* 30-second video, required */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>30-second video *</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
          Walk slowly around the tree. The camera stops by itself after 30 seconds.
        </Text>

        {data.videoUri ? (
          <View style={styles.videoDone}>
            <Ionicons name="checkmark-circle" size={28} color={colors.success} />
            <View style={{ flex: 1 }}>
              <Text variant="paragraph" color="text" style={{ fontWeight: '600' }}>
                {fromGallery ? 'Video chosen' : 'Video recorded'}
              </Text>
              {fromGallery && (
                <Text variant="small" color="textSecondary">Only the first 30 seconds are kept.</Text>
              )}
            </View>
            <TouchableOpacity
              onPress={() => (fromGallery ? chooseVideo() : setRecorderOpen(true))}
              style={styles.videoAction}
              accessibilityLabel={fromGallery ? 'Choose another video' : 'Record the video again'}
            >
              <Ionicons name="refresh" size={22} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={removeVideo}
              style={styles.videoAction}
              accessibilityLabel="Remove video"
            >
              <Ionicons name="trash-outline" size={22} color={colors.error} />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TouchableOpacity style={styles.fileButton} onPress={() => setRecorderOpen(true)}>
              <Ionicons name="videocam-outline" size={36} color={colors.primary} style={{ marginBottom: 8 }} />
              <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>Record 30 seconds</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.galleryButton}
              onPress={chooseVideo}
              disabled={picking}
              accessibilityLabel="Choose a video from the phone"
            >
              {picking ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : (
                <Ionicons name="images-outline" size={24} color={colors.primary} />
              )}
              <View style={{ flex: 1 }}>
                <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>Choose a video from the phone</Text>
                <Text variant="small" color="textSecondary">At least 30 seconds. Only the first 30 are kept.</Text>
              </View>
            </TouchableOpacity>
          </>
        )}

        <VideoRecorder30s
          visible={recorderOpen}
          onClose={() => setRecorderOpen(false)}
          onRecorded={(uri) => {
            onChange('videoUri', uri);
            onChange('videoSource', 'recorded');
          }}
        />
      </View>

      {/* Location */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Location (Lat/Lng) *</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>Tap the GPS button to fetch your coordinates.</Text>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={[styles.input, { flex: 1, backgroundColor: '#F8FAFC', justifyContent: 'center' }]}>
            <Text variant="paragraph" color={data.latitude !== undefined ? 'text' : 'textSecondary'}>
              {data.latitude !== undefined && data.longitude !== undefined
                ? `${data.latitude.toFixed(6)}, ${data.longitude.toFixed(6)}`
                : 'Not fetched'}
            </Text>
          </View>
          <TouchableOpacity
            style={{ backgroundColor: colors.primary, padding: 12, borderRadius: theme.borderRadius.md }}
            onPress={getLocation}
            disabled={isLocating}
          >
            {isLocating ? (
               <ActivityIndicator size="small" color={colors.white} />
            ) : (
               <Ionicons name="location-outline" size={24} color={colors.white} />
            )}
          </TouchableOpacity>
        </View>
        {locationError && <Text variant="small" color="error" style={{ marginTop: 4 }}>{locationError}</Text>}
      </View>

      {/* Notes */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Additional Notes</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>Any extra information about the tree's health.</Text>
        <TextInput
          style={styles.input}
          placeholder="Enter Additional Notes"
          placeholderTextColor={colors.textSecondary}
          value={data.notes || ''}
          onChangeText={(val) => onChange('notes', val)}
          multiline
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  fieldContainer: { marginBottom: theme.spacing.lg },
  fieldLabel: { marginBottom: 4 },
  fieldDesc: { marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    color: colors.text,
    fontSize: 16,
    minHeight: 48,
  },
  fileButton: {
    borderColor: colors.primary,
    borderStyle: 'dashed',
    borderWidth: 2,
    backgroundColor: '#F0FDF4',
    padding: 28,
    alignItems: 'center',
    borderRadius: theme.borderRadius.md
  },
  galleryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: theme.borderRadius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
  },
  videoDone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: theme.borderRadius.md,
    backgroundColor: '#F0FDF4',
    borderWidth: 1,
    borderColor: colors.border,
  },
  videoAction: { padding: 6 },
});
