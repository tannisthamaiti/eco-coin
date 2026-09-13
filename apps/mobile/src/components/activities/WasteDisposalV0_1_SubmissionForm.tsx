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
 * CAMERA ONLY, NO GALLERY. The round is approved without an officer, so the
 * photo has to be taken now. A gallery would let an old or downloaded picture
 * through, and the image check only catches one that was already sent here.
 *
 * LOCATION TAKEN WITH THE PHOTO. A separate "fetch location" step, as on the
 * tree form, invites a photo from one place and a location from another. It is
 * fetched the moment the photo is taken, with a retry if it fails.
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

  const takePhoto = async () => {
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera needed', 'Please allow the camera to take the photo.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true });
      if (!result.canceled) {
        onChange('photoUrl', result.assets[0].uri);
        onChange('photoBase64', result.assets[0].base64);
        // A new photo needs its own location, not the last one's.
        onChange('latitude', undefined);
        onChange('longitude', undefined);
        fetchLocation();
      }
    } catch {
      Alert.alert('Camera unavailable', 'This phone could not open the camera.');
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
          <View style={styles.imagePreview}>
            <Image source={{ uri: data.photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
            <TouchableOpacity style={styles.retakeBtn} onPress={takePhoto} accessibilityLabel="Take the photo again">
              <Ionicons name="camera-reverse-outline" size={20} color={colors.white} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.fileButton} onPress={takePhoto}>
            <Ionicons name="camera-outline" size={36} color="#0E7490" style={{ marginBottom: 8 }} />
            <Text variant="paragraph" style={{ fontWeight: '600', color: '#0E7490' }}>Take photo</Text>
          </TouchableOpacity>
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
  imagePreview: {
    position: 'relative', width: '100%', height: 220,
    borderRadius: theme.borderRadius.md, overflow: 'hidden',
  },
  retakeBtn: {
    position: 'absolute', top: 8, right: 8,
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
