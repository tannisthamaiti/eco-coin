import React from 'react';
import { View, StyleSheet, ScrollView, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { CreateProfileSchema, CreateProfileDto } from '@repo/shared';
import { Text } from '../../components/Text';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { theme } from '../../styles/theme';
import { useCreateProfileMutation } from '../../hooks/useUser';
import { JHARKHAND_DATA } from '../../assets/data/jharkhand';

export default function CreateProfileScreen() {
  const router = useRouter();
  const createProfileMutation = useCreateProfileMutation();

  const { control, handleSubmit, watch, setValue, formState: { errors } } = useForm<CreateProfileDto>({
    resolver: zodResolver(CreateProfileSchema),
    defaultValues: {
      address: {
        country: '',
        state: '',
        district: '',
        block: '',
        village: '',
        pincode: '',
        restAddress: '',
      } as any
    }
  });

  const selectedCountry = watch('address.country');
  const selectedState = watch('address.state');
  const selectedDistrict = watch('address.district');

  const districtOptions = JHARKHAND_DATA.districts.map(d => ({ label: d.name, value: d.name }));
  
  const blockOptions = selectedDistrict
    ? JHARKHAND_DATA.districts.find(d => d.name === selectedDistrict)?.blocks.map(b => ({ label: b, value: b })) || []
    : [];

  const onSubmit = (data: CreateProfileDto) => {
    createProfileMutation.mutate(data, {
      onSuccess: () => {
        router.back(); // Return to profile tab
      },
      onError: (err) => {
        console.error("Failed to create profile", err);
      }
    });
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={{ flex: 1 }}
      >
        <ScrollView 
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <Text variant="heading" style={styles.title}>
            Create Profile
          </Text>
          <Text variant="paragraph" color="textSecondary" style={styles.subtitle}>
            Set up your address to start using Eco-Coin.
          </Text>

          <View style={styles.form}>
            <Controller
              control={control}
              name="address.country"
              render={({ field: { onChange, value } }) => (
                <View style={styles.fieldContainer}>
                  <Select
                    label="Country"
                    value={value}
                    options={[{ label: 'India', value: 'India' }]}
                    onSelect={(val) => {
                      onChange(val);
                      setValue('address.state', '' as any);
                      setValue('address.district', '');
                      setValue('address.block', '');
                    }}
                    placeholder="Select your country"
                  />
                  {errors.address?.country && <Text variant="small" color="error">Country is required</Text>}
                </View>
              )}
            />

            <Controller
              control={control}
              name="address.state"
              render={({ field: { onChange, value } }) => (
                <View style={styles.fieldContainer}>
                  <Select
                    label="State"
                    value={value}
                    options={[{ label: 'Jharkhand', value: 'Jharkhand' }]}
                    onSelect={(val) => {
                      onChange(val);
                      setValue('address.district', '');
                      setValue('address.block', '');
                    }}
                    placeholder={selectedCountry ? "Select your state" : "Select a country first"}
                    disabled={!selectedCountry}
                  />
                  {errors.address?.state && <Text variant="small" color="error">State is required</Text>}
                </View>
              )}
            />

            <Controller
              control={control}
              name="address.district"
              render={({ field: { onChange, value } }) => (
                <View style={styles.fieldContainer}>
                  <Select
                    label="District"
                    value={value}
                    options={districtOptions}
                    onSelect={(val) => {
                      onChange(val);
                      setValue('address.block', '');
                    }}
                    placeholder={selectedState ? "Select your district" : "Select a state first"}
                    disabled={!selectedState}
                  />
                  {errors.address?.district && <Text variant="small" color="error">{errors.address.district.message}</Text>}
                </View>
              )}
            />

            <Controller
              control={control}
              name="address.block"
              render={({ field: { onChange, value } }) => (
                <View style={styles.fieldContainer}>
                  <Select
                    label="Block"
                    value={value}
                    options={blockOptions}
                    onSelect={(val) => {
                      onChange(val);
                    }}
                    placeholder={selectedDistrict ? "Select your block" : "Select a district first"}
                    disabled={!selectedDistrict}
                  />
                  {errors.address?.block && <Text variant="small" color="error">{errors.address.block.message}</Text>}
                </View>
              )}
            />

            <Controller
              control={control}
              name="address.village"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Village Name"
                  placeholder="Enter your village"
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                  error={errors.address?.village?.message}
                />
              )}
            />

            <Controller
              control={control}
              name="address.restAddress"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Detailed Address"
                  placeholder="House number, Street, Landmark"
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                  error={errors.address?.restAddress?.message}
                  multiline
                  numberOfLines={3}
                  style={styles.textArea}
                />
              )}
            />

            <Controller
              control={control}
              name="address.pincode"
              render={({ field: { onChange, onBlur, value } }) => (
                <Input
                  label="Pincode"
                  placeholder="6-digit pincode"
                  onBlur={onBlur}
                  onChangeText={onChange}
                  value={value}
                  keyboardType="numeric"
                  maxLength={6}
                  error={errors.address?.pincode?.message}
                />
              )}
            />

            <Button 
              title={createProfileMutation.isPending ? "Saving..." : "Save Profile"} 
              onPress={handleSubmit(onSubmit)}
              disabled={createProfileMutation.isPending}
              style={styles.submitBtn}
            />
            <Button 
              title="Cancel" 
              variant="outline"
              onPress={() => router.back()}
              disabled={createProfileMutation.isPending}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  content: {
    padding: theme.spacing.xl,
  },
  title: {
    marginBottom: theme.spacing.xs,
  },
  subtitle: {
    marginBottom: theme.spacing.xl,
  },
  form: {
    width: '100%',
  },
  fieldContainer: {
    marginBottom: theme.spacing.sm,
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
    paddingTop: theme.spacing.sm,
  },
  submitBtn: {
    marginTop: theme.spacing.md,
    marginBottom: theme.spacing.sm,
  }
});
