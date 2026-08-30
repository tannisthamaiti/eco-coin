import React from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, Image, Alert, Linking } from 'react-native';
import { Text } from '../Text';
import { colors, theme } from '../../styles/theme';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';

interface Props {
  data: Record<string, any>;
  onChange: (key: string, value: any) => void;
  registrationUrl?: string;
}

const DEFAULT_REGISTRATION_URL = 'https://terigreenolympiad.com/login';

/**
 * Proof of a Green Olympiad registration.
 *
 * Two deliberate differences from the tree form:
 *
 * NO GPS. A registration happens on a website, so coordinates would record
 * where a child was sitting when they uploaded a screenshot and prove nothing
 * about the registration itself. Not collected.
 *
 * GALLERY FIRST. The proof is a confirmation screen the student already has on
 * their phone. Opening the camera first, as the tree form does, would be the
 * wrong default for a photo that cannot be taken with one.
 */
export function GreenOlympiadV0_1_SubmissionForm({ data, onChange, registrationUrl }: Props) {
  const url = registrationUrl || DEFAULT_REGISTRATION_URL;

  const pickProof = () => {
    Alert.alert('Upload proof', 'Where is your registration confirmation?', [
      {
        text: 'Gallery / Screenshots',
        onPress: async () => {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) {
            Alert.alert('Permission needed', 'Please allow access to your photos.');
            return;
          }
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            quality: 0.7,
            base64: true,
          });
          if (!result.canceled) {
            onChange('photoUrl', result.assets[0].uri);
            onChange('photoBase64', result.assets[0].base64);
          }
        },
      },
      {
        text: 'Camera',
        onPress: async () => {
          try {
            const permission = await ImagePicker.requestCameraPermissionsAsync();
            if (!permission.granted) {
              Alert.alert('Permission needed', 'Please allow camera access.');
              return;
            }
            const result = await ImagePicker.launchCameraAsync({ quality: 0.7, base64: true });
            if (!result.canceled) {
              onChange('photoUrl', result.assets[0].uri);
              onChange('photoBase64', result.assets[0].base64);
            }
          } catch {
            Alert.alert('Camera unavailable', 'Please pick the screenshot from your gallery.');
          }
        },
      },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  return (
    <View style={styles.container}>
      {/* Where to register, before asking for proof of having done so. A
          student who has not registered yet would otherwise be stuck on a
          screen demanding evidence of a step nothing told them to take. */}
      <TouchableOpacity style={styles.linkCard} onPress={() => Linking.openURL(url)}>
        <Ionicons name="globe-outline" size={22} color={colors.primary} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text variant="paragraph" weight="bold">Register first</Text>
          <Text variant="small" color="textSecondary">
            Not registered yet? Open the Green Olympiad website, then come back with your
            confirmation.
          </Text>
        </View>
        <Ionicons name="open-outline" size={18} color={colors.textSecondary} />
      </TouchableOpacity>

      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>
          Proof of Registration *
        </Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
          A screenshot or photo of your registration confirmation.
        </Text>

        {data.photoUrl ? (
          <View style={styles.imagePreview}>
            <Image source={{ uri: data.photoUrl }} style={{ width: '100%', height: '100%' }} resizeMode="contain" />
            <TouchableOpacity style={styles.closeBtn} onPress={() => onChange('photoUrl', undefined)}>
              <Ionicons name="close" size={20} color={colors.white} />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.fileButton} onPress={pickProof}>
            <Ionicons name="image-outline" size={32} color={colors.primary} style={{ marginBottom: 8 }} />
            <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>
              Choose screenshot
            </Text>
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>Registration Number</Text>
        <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
          The number on your confirmation, if you have it. Optional.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="e.g. GO2026-12345"
          placeholderTextColor={colors.textSecondary}
          value={data.registrationId || ''}
          onChangeText={(val) => onChange('registrationId', val)}
          autoCapitalize="characters"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { width: '100%' },
  linkCard: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: '#F7F9FC', borderRadius: theme.borderRadius.lg,
    borderWidth: 1, borderColor: '#EAF0F6',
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
    borderColor: colors.primary, borderStyle: 'dashed', borderWidth: 2,
    backgroundColor: '#F0F4FF', padding: 24, alignItems: 'center',
    borderRadius: theme.borderRadius.md,
  },
  imagePreview: {
    position: 'relative', width: '100%', height: 260,
    borderRadius: theme.borderRadius.md, overflow: 'hidden',
    backgroundColor: '#F1F5F9',
  },
  closeBtn: {
    position: 'absolute', top: 8, right: 8,
    backgroundColor: 'rgba(0,0,0,0.5)', padding: 8, borderRadius: 20,
  },
});
