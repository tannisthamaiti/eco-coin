import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, Image, ActivityIndicator, Alert } from 'react-native';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import { CURRENCY_NAME } from '../../constants/currency';

interface Props {
  data: Record<string, any>;
  onChange: (key: string, value: any) => void;
}

/**
 * Proof that waste went somewhere proper, paid at once when the checks pass.
 *
 * CAMERA FIRST, GALLERY ALLOWED. Taking the photo now is the first choice. A
 * photo chosen from the phone is accepted too, and runs through the same
 * checks. The risk is known and accepted: the round is approved without an
 * officer, and the image check only catches a photo that was already sent
 * here, so an old or downloaded picture can pass. The round records that the
 * photo came from the gallery, so these payments can be found and reviewed.
 *
 * LOCATION TAKEN WITH THE PHOTO. A separate "fetch location" step, as on the
 * tree form, invites a photo from one place and a location from another. It is
 * fetched the moment the photo is taken or chosen, with a retry if it fails.
 * For a chosen photo that is where the phone is now, not where the photo was
 * taken.
 */
export function WasteDisposalV0_1_SubmissionForm({ data, onChange }: Props) {
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);

  const fetchLocation = async () => {
    setLocating(true);
    setLocationError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationError('Location is needed. Please allow it and try again.');
        return;
      }
      let position;
      try {
        position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      } catch {
        position = await Location.getLastKnownPositionAsync();
        if (!position) throw new Error('Could not find your location.');
      }
      onChange('latitude', position.coords.latitude);
      onChange('longitude', position.coords.longitude);
    } catch (err: any) {
      setLocationError(err?.message || 'Could not find your location.');
    } finally {
      setLocating(false);
    }
  };

  const acceptPhoto = (asset: ImagePicker.ImagePickerAsset, source: 'camera' | 'uploaded') => {
    onChange('photoUrl', asset.uri);
    onChange('photoBase64', asset.base64);
    onChange('photoSource', source);
    // A new photo needs its own location, not the last one's.
    onChange('latitude', undefined);
    onChange('longitude', undefined);
    fetchLocation();
  };

  const takePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera needed', 'Please allow the camera to take the photo.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true });
      if (!result.canceled && result.assets?.[0]) acceptPhoto(result.assets[0], 'camera');
    } catch {
      Alert.alert('Camera unavailable', 'This phone could not open the camera.');
    }
  };

  const choosePhoto = async () => {
    try {
      // Same compression as the camera, so a gallery photo is no larger to
      // upload and stays well under the photo bucket's 10 MB limit.
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, base64: true });
      if (!result.canceled && result.assets?.[0]) acceptPhoto(result.assets[0], 'uploaded');
    } catch {
      Alert.alert('Photos unavailable', 'This phone could not open its photos.');
    }
  };

  const hasLocation = typeof data.latitude === 'number' && typeof data.longitude === 'number';

  return (
    <View style={styles.container}>
      <View style={styles.infoCard}>
        <Ionicons name="flash-outline" size={22} color="#0E7490" />
        <Text variant="small" color="text" style={{ flex: 1 }}>
          Checked straight away. If the photo passes, {CURRENCY_NAME} is added to your wallet at once.
        </Text>
      </View>

      {/* Photo */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Photo *</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
          Show the waste going into a bin or to a collection point.
        </Text>

        {data.photoUrl ? (
          <>
            <View style={styles.imagePreview}>
              <Image source={{ uri: data.photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              <View style={styles.previewActions}>
                <TouchableOpacity style={styles.previewBtn} onPress={takePhoto} accessibilityLabel="Take the photo again">
                  <Ionicons name="camera-reverse-outline" size={20} color={colors.white} />
                </TouchableOpacity>
                <TouchableOpacity style={styles.previewBtn} onPress={choosePhoto} accessibilityLabel="Choose another photo from the phone">
                  <Ionicons name="images-outline" size={20} color={colors.white} />
                </TouchableOpacity>
              </View>
            </View>
            {data.photoSource === 'uploaded' && (
              <Text variant="small" color="textSecondary" style={{ marginTop: 6 }}>Chosen from the phone</Text>
            )}
          </>
        ) : (
          <>
            <TouchableOpacity style={styles.fileButton} onPress={takePhoto}>
              <Ionicons name="camera-outline" size={36} color="#0E7490" style={{ marginBottom: 8 }} />
              <Text variant="paragraph" style={{ fontWeight: '600', color: '#0E7490' }}>Take photo</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.galleryButton} onPress={choosePhoto} accessibilityLabel="Choose a photo from the phone">
              <Ionicons name="images-outline" size={24} color="#0E7490" />
              <Text variant="paragraph" style={{ fontWeight: '600', color: '#0E7490' }}>Choose a photo from the phone</Text>
            </TouchableOpacity>
          </>
        )}
      </View>

      {/* Location, taken with the photo */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Location *</Text>
        <View style={styles.locationRow}>
          {locating ? (
            <>
              <ActivityIndicator size="small" color="#0E7490" />
              <Text variant="paragraph" color="textSecondary" style={{ flex: 1 }}>Finding your location…</Text>
            </>
          ) : hasLocation ? (
            <>
              <Ionicons name="location" size={22} color={colors.success} />
              <Text variant="paragraph" color="text" style={{ flex: 1 }}>
                {data.latitude.toFixed(5)}, {data.longitude.toFixed(5)}
              </Text>
            </>
          ) : (
            <>
              <Ionicons name="location-outline" size={22} color={colors.textSecondary} />
              <Text variant="paragraph" color="textSecondary" style={{ flex: 1 }}>
                {data.photoUrl ? 'No location yet' : 'Taken with the photo'}
              </Text>
            </>
          )}
          {data.photoUrl && !locating && (
            <TouchableOpacity style={styles.retryBtn} onPress={fetchLocation} accessibilityLabel="Find location again">
              <Ionicons name="refresh" size={20} color={colors.white} />
            </TouchableOpacity>
          )}
        </View>
        {locationError && <Text variant="small" color="error" style={{ marginTop: 4 }}>{locationError}</Text>}
      </View>

      {/* Notes */}
      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Notes</Text>
        <TextInput
          style={styles.input}
          placeholder="What did you dispose of? Optional."
          placeholderTextColor={colors.textSecondary}
          value={data.notes || ''}
          onChangeText={(val) => onChange('notes', val)}
          multiline
          maxLength={500}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  infoCard: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#ECFEFF', borderRadius: theme.borderRadius.lg,
    borderWidth: 1, borderColor: '#A5F3FC',
    padding: theme.spacing.md, marginBottom: theme.spacing.lg,
  },
  fieldContainer: { marginBottom: theme.spacing.lg },
  fieldLabel: { marginBottom: 4 },
  fieldDesc: { marginBottom: 8 },
  input: {
    borderWidth: 1, borderColor: colors.border, borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md, color: colors.text, fontSize: 16, minHeight: 48,
  },
  fileButton: {
    borderColor: '#0E7490', borderStyle: 'dashed', borderWidth: 2,
    backgroundColor: '#ECFEFF', padding: 28, alignItems: 'center',
    borderRadius: theme.borderRadius.md,
  },
  galleryButton: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 10,
    paddingVertical: 12, paddingHorizontal: 14,
    borderWidth: 1, borderColor: colors.border, borderRadius: theme.borderRadius.md,
    backgroundColor: colors.white,
  },
  imagePreview: {
    position: 'relative', width: '100%', height: 220,
    borderRadius: theme.borderRadius.md, overflow: 'hidden',
  },
  previewActions: {
    position: 'absolute', top: 8, right: 8, flexDirection: 'row', gap: 8,
  },
  previewBtn: {
    backgroundColor: 'rgba(0,0,0,0.5)', padding: 10, borderRadius: 22,
  },
  locationRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderColor: colors.border, borderRadius: theme.borderRadius.md,
    backgroundColor: '#F8FAFC', paddingHorizontal: theme.spacing.md, minHeight: 52,
  },
  retryBtn: {
    backgroundColor: '#0E7490', padding: 8, borderRadius: theme.borderRadius.md,
  },
});
