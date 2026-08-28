import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '../../../../components/Text';
import { Button } from '../../../../components/Button';
import { SchemaForm } from '../../../../components/SchemaForm';
import { colors, theme } from '../../../../styles/theme';
import { useActivities } from '../../../../hooks/useActivities';
import { useCreateEvent } from '../../../../hooks/useEvents';

export default function CreateEventScreen() {
  const router = useRouter();
  const { activityId, versionId } = useLocalSearchParams<{ activityId: string; versionId: string }>();
  const { data: response } = useActivities();
  const { mutateAsync: createEvent, isPending } = useCreateEvent();

  // Find the schema
  const activity = response?.data?.find(a => a.id === activityId);
  const version = activity?.versions.find(v => v.id === versionId);
  const schema = version?.creationSchema as any;

  const [currentStep, setCurrentStep] = useState(1);
  
  // States to hold the form data
  const [generalData, setGeneralData] = useState<Record<string, any>>({});
  const [rewardsData, setRewardsData] = useState<Record<string, any>>({});
  const [eligibilityData, setEligibilityData] = useState<Record<string, any>>({});

  if (!activity || !version || !schema) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
        <View style={styles.centerContent}>
          <Text variant="paragraph" color="error">Schema not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const rewardsSchema = schema.properties?.rewards;
  const eligibilitySchema = schema.properties?.eligibility;

  // We can treat Step 1 general info as a schema for SchemaForm too!
  const generalSchema = {
    type: 'object',
    properties: {
      title: { type: 'string', title: 'Event Title', description: 'Name of the event (defaults to template name)' },
      description: { type: 'string', title: 'Event Description' },
      startDate: { type: 'string', format: 'date', title: 'Start Date', description: 'Optional. Defaults to now.' },
      endDate: { type: 'string', format: 'date', title: 'End Date', description: 'Optional. Leave empty for ongoing events.' }
    }
  };

  const onSubmit = async () => {
    if (currentStep === 1) {
      setCurrentStep(2);
    } else if (currentStep === 2 && eligibilitySchema) {
      setCurrentStep(3);
    } else {
      try {
        await createEvent({
          activityVersionId: version.id,
          title: generalData.title || `${activity.name} Event`,
          description: generalData.description || `Automatically created event from ${activity.name} template.`,
          startDate: generalData.startDate ? new Date(`${generalData.startDate.trim()}T00:00:00Z`).toISOString() : undefined,
          endDate: generalData.endDate ? new Date(`${generalData.endDate.trim()}T00:00:00Z`).toISOString() : undefined,
          creationData: {
            rewards: rewardsData,
          },
          eligibilityRules: {
            eligibility: eligibilityData,
          }
        });
        alert('Event Created Successfully!');
        router.push('/(main)/admin/dashboard');
      } catch (err) {
        alert('Failed to create event. Please try again.');
        console.error(err);
      }
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top']}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => currentStep > 1 ? setCurrentStep(currentStep - 1) : router.back()} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text variant="heading" color="text">
          Configure Event
        </Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.progressContainer}>
        <View style={[styles.progressBar, { width: currentStep === 1 ? '33%' : currentStep === 2 ? '66%' : '100%' }]} />
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.formCard}>
          <Text variant="cardHeading" color="primaryDark" style={styles.stepTitle}>
            {currentStep === 1 ? 'General Information' : currentStep === 2 ? rewardsSchema?.title || 'Rewards' : eligibilitySchema?.title || 'Eligibility Rules'}
          </Text>
          
          {currentStep === 1 && (
            <SchemaForm 
              schema={generalSchema} 
              data={generalData} 
              onChange={(k, v) => setGeneralData(prev => ({ ...prev, [k]: v }))} 
            />
          )}

          {currentStep === 2 && rewardsSchema && (
            <SchemaForm 
              schema={rewardsSchema} 
              data={rewardsData} 
              onChange={(k, v) => setRewardsData(prev => ({ ...prev, [k]: v }))} 
            />
          )}

          {currentStep === 3 && eligibilitySchema && (
            <SchemaForm 
              schema={eligibilitySchema} 
              data={eligibilityData} 
              onChange={(k, v) => setEligibilityData(prev => ({ ...prev, [k]: v }))} 
            />
          )}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Button 
          title={isPending ? "Creating..." : currentStep === 1 ? "Next: Rewards" : currentStep === 2 && eligibilitySchema ? "Next: Eligibility Rules" : "Publish Event"} 
          onPress={onSubmit}
          style={styles.submitBtn}
          disabled={isPending}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.lg,
    paddingBottom: theme.spacing.md,
  },
  backBtn: {
    padding: theme.spacing.sm,
    marginLeft: -theme.spacing.sm,
  },
  progressContainer: {
    height: 4,
    backgroundColor: colors.border,
    width: '100%',
  },
  progressBar: {
    height: '100%',
    backgroundColor: colors.primary,
  },
  scrollContent: {
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.xl,
    paddingBottom: theme.spacing.xxl,
  },
  formCard: {},
  stepTitle: {
    fontSize: 20,
    marginBottom: theme.spacing.xl,
  },
  footer: {
    paddingHorizontal: theme.spacing.xl,
    paddingTop: theme.spacing.md,
    paddingBottom: theme.spacing.xl,
    backgroundColor: '#F8FAFC',
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  submitBtn: {
    width: '100%',
    height: 56,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  }
});
