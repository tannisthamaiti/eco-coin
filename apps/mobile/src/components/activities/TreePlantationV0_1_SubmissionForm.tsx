import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, Image, ActivityIndicator, Alert } from 'react-native';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { VideoRecorder30s } from '../VideoRecorder30s';

interface Props {
  data: Record<string, any>;
  onChange: (key: string, value: any) => void;
}

export function TreePlantationV0_1_SubmissionForm({ data, onChange }: Props) {
  const [isLocating, setIsLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [recorderOpen, setRecorderOpen] = useState(false);

  const takePhoto = () => {
    Alert.alert(
      "Upload Photo",
      "Choose photo source",
      [
        {
          text: "Camera",
          onPress: async () => {
            try {
              const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
              if (permissionResult.granted === false) {
                Alert.alert("Error", "Camera permissions not granted.");
                return;
              }
              const result = await ImagePicker.launchCameraAsync({
                allowsEditing: true,
                aspect: [4, 3],
                quality: 0.7,
                base64: true,
              });
              if (!result.canceled) {
                onChange('photoUrl', result.assets[0].uri);
                onChange('photoBase64', result.assets[0].base64);
              }
            } catch (err) {
              Alert.alert("Camera Error", "Camera is not available (e.g. on emulator). Please use Gallery instead.");
            }
          }
        },
        {
          text: "Gallery",
          onPress: async () => {
            const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
            if (permissionResult.granted === false) {
              Alert.alert("Error", "Gallery permissions not granted.");
              return;
            }
            const result = await ImagePicker.launchImageLibraryAsync({
              mediaTypes: ImagePicker.MediaTypeOptions.Images,
              allowsEditing: true,
              aspect: [4, 3],
              quality: 0.7,
              base64: true,
            });
            if (!result.canceled) {
              onChange('photoUrl', result.assets[0].uri);
              onChange('photoBase64', result.assets[0].base64);
            }
          }
        },
        { text: "Cancel", style: "cancel" }
      ]
    );
  };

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

  return (
    <View style={styles.container}>
      {/* Photo */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Tree Photo *</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>Upload a clear photo of the planted tree.</Text>

        {data.photoUrl ? (
          <View style={styles.imagePreview}>
            <Image source={{ uri: data.photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
            <TouchableOpacity
              style={styles.closeBtn}
              onPress={() => onChange('photoUrl', undefined)}
            >
              <Ionicons name="close" size={20} color={colors.white} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity
            style={styles.fileButton}
            onPress={takePhoto}
          >
            <Ionicons name="camera-outline" size={32} color={colors.primary} style={{ marginBottom: 8 }} />
            <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>Open Camera</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* 30-second video. Optional, so a household with a weak connection can
          still submit with the photo alone. */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>30-second video</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
          Optional. Walk slowly around the tree. The camera stops by itself.
        </Text>

        {data.videoUri ? (
          <View style={styles.videoDone}>
            <Ionicons name="checkmark-circle" size={28} color={colors.success} />
            <Text variant="paragraph" color="text" style={{ flex: 1, fontWeight: '600' }}>Video recorded</Text>
            <TouchableOpacity
              onPress={() => onChange('videoUri', undefined)}
              style={styles.videoRemove}
              accessibilityLabel="Remove video"
            >
              <Ionicons name="trash-outline" size={22} color={colors.error} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.fileButton} onPress={() => setRecorderOpen(true)}>
            <Ionicons name="videocam-outline" size={32} color={colors.primary} style={{ marginBottom: 8 }} />
            <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>Record 30 seconds</Text>
          </TouchableOpacity>
        )}

        <VideoRecorder30s
          visible={recorderOpen}
          onClose={() => setRecorderOpen(false)}
          onRecorded={(uri) => onChange('videoUri', uri)}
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
    padding: 24,
    alignItems: 'center',
    borderRadius: theme.borderRadius.md
  },
  imagePreview: {
    position: 'relative',
    width: '100%',
    height: 200,
    borderRadius: theme.borderRadius.md,
    overflow: 'hidden'
  },
  closeBtn: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(0,0,0,0.5)',
    padding: 8,
    borderRadius: 20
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
  videoRemove: { padding: 6 },
});
