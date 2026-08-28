import React, { useState } from 'react';
import { View, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator, ImageBackground } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { Text } from '../../../../components/Text';
import { Button } from '../../../../components/Button';
import { colors, theme } from '../../../../styles/theme';
import { usePublicEventDetail, useParticipateInEvent, useMyParticipations } from '../../../../hooks/useEvents';
import { ProfileGate } from '../../../../components/ProfileGate';
import { SchemaForm } from '../../../../components/SchemaForm';
import { useProfileStore } from '../../../../store/profileStore';

const ACTIVITY_BG_MAP: Record<string, any> = {
  TREE_PLANTATION: require('../../../../../assets/expo.icon/Assets/tree_plantation_card_bg.png'),
};

export default function UserEventDetailScreen() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const router = useRouter();

  const { data: response, isLoading: isLoadingEvent, isError } = usePublicEventDetail(eventId);
  const event = response?.data;
  
  const participateMutation = useParticipateInEvent(eventId);
  const { activeProfileId } = useProfileStore();

  // The screen used to render the form unconditionally, so after a successful
  // application nothing changed on screen and the obvious thing to do was tap
  // again -- which returns "already participated" and reads like a failure.
  const { data: myParticipations, isLoading: participationsLoading } = useMyParticipations();
  const existingParticipation = myParticipations?.data?.find(
    (p: any) => p.eventId === eventId,
  );
  
  // Dummy state for form participation
  const [participationData, setParticipationData] = useState<Record<string, any>>({});

  if (isLoadingEvent) {
    return (
      <SafeAreaView style={[styles.container, styles.centerContent]} edges={['top']}>
        <ActivityIndicator size="large" color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (isError || !event) {
    return (
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.push('/(main)/(user)/events')} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
        </View>
        <View style={styles.centerContent}>
          <Text variant="paragraph" color="error">Event not found.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const participationSchema = event.participationSchema || {};

  return (
    <ProfileGate>
      <SafeAreaView style={styles.container} edges={['top']}>
        <View style={styles.header}>
          <TouchableOpacity onPress={() => router.push('/(main)/(user)/events')} style={styles.backBtn}>
            <Ionicons name="arrow-back" size={24} color={colors.text} />
          </TouchableOpacity>
          <Text variant="heading" color="text">Event Details</Text>
          <View style={{ width: 24 }} />
        </View>

        <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
          
          {/* HERO CARD */}
          {ACTIVITY_BG_MAP[event.activityTypeIdentifier || ''] ? (
            <ImageBackground 
              source={ACTIVITY_BG_MAP[event.activityTypeIdentifier || '']}
              style={styles.heroCard}
              resizeMode="cover"
            >
              <View style={styles.heroContent}>
                <View style={styles.heroBadge}>
                  <Ionicons name="leaf" size={12} color="#166534" />
                  <Text variant="small" color="text" style={{ color: '#166534', marginLeft: 4, fontWeight: '600' }}>
                    Activity
                  </Text>
                </View>
                <Text variant="heading" color="primaryDark" style={styles.heroTitle} numberOfLines={2}>{event.title}</Text>
              </View>
            </ImageBackground>
          ) : (
            <View style={styles.heroCard}>
              <LinearGradient 
                colors={['#E6F7EF', '#F3FAFF']} 
                style={StyleSheet.absoluteFill} 
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
              />
              <View style={styles.heroContent}>
                <View style={styles.heroBadge}>
                  <Ionicons name="leaf" size={12} color="#166534" />
                  <Text variant="small" color="text" style={{ color: '#166534', marginLeft: 4, fontWeight: '600' }}>
                    Activity
                  </Text>
                </View>
                <Text variant="heading" color="primaryDark" style={styles.heroTitle} numberOfLines={2}>{event.title}</Text>
              </View>
            </View>
          )}

          {/* ABOUT EVENT CARD */}
          <View style={styles.card}>
            <View style={styles.cardHeader}>
              <Ionicons name="information-circle-outline" size={20} color={colors.primary} />
              <Text variant="subheading" color="text" style={{ marginLeft: theme.spacing.sm }}>About Event</Text>
            </View>
            <Text variant="paragraph" color="textSecondary" style={{ marginTop: theme.spacing.sm }}>
              {event.description}
            </Text>
            
            <View style={styles.metaRow}>
              <View style={styles.metaItem}>
                <Ionicons name="calendar-outline" size={18} color={colors.textSecondary} />
                <Text variant="small" color="textSecondary" style={styles.metaText}>
                  Starts: {new Date(event.startDate).toLocaleDateString()}
                </Text>
              </View>
              {event.endDate && (
                <View style={styles.metaItem}>
                  <Ionicons name="flag-outline" size={18} color={colors.textSecondary} />
                  <Text variant="small" color="textSecondary" style={styles.metaText}>
                    Ends: {new Date(event.endDate).toLocaleDateString()}
                  </Text>
                </View>
              )}
            </View>
          </View>

          {/* ALREADY PARTICIPATING */}
          {existingParticipation && (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="checkmark-circle" size={20} color={colors.primary} />
                <Text variant="subheading" color="text" style={{ marginLeft: theme.spacing.sm }}>
                  You have applied
                </Text>
              </View>
              <Text variant="paragraph" color="textSecondary" style={{ marginTop: theme.spacing.sm }}>
                Applied on{' '}
                {new Date(existingParticipation.joinedAt).toLocaleDateString(undefined, {
                  day: 'numeric', month: 'short', year: 'numeric',
                })}
                .
              </Text>
              <Button
                title="View my submissions"
                onPress={() =>
                  router.push(
                    `/(main)/(user)/participations/${existingParticipation.participationId}`,
                  )
                }
                style={{ marginTop: theme.spacing.lg }}
              />
            </View>
          )}

          {/* PARTICIPATION FORM -- hidden once applied, and while we are still
              finding out, so the button cannot be tapped into a duplicate. */}
          {!existingParticipation && !participationsLoading &&
            Object.keys(participationSchema.properties || {}).length > 0 && (
            <View style={styles.card}>
              <View style={styles.cardHeader}>
                <Ionicons name="document-text-outline" size={20} color={colors.primary} />
                <Text variant="subheading" color="text" style={{ marginLeft: theme.spacing.sm }}>Participation Details</Text>
              </View>
              <Text variant="paragraph" color="textSecondary" style={{ marginTop: theme.spacing.sm, marginBottom: theme.spacing.lg }}>
                Please fill in the required details to participate in this event.
              </Text>

              <SchemaForm 
                schema={participationSchema} 
                data={participationData} 
                onChange={(key, value) => setParticipationData({ ...participationData, [key]: value })} 
              />

              <Button 
                title={participateMutation.isPending ? "Applying..." : "Apply to Participate"} 
                onPress={() => {
                  if (!activeProfileId) {
                    alert("No active profile selected");
                    return;
                  }
                  // The server resolves the account from the token and ignores
                  // this value; it is sent only because the DTO still requires
                  // the field.
                  participateMutation.mutate({ accountId: activeProfileId, participationData }, {
                    onSuccess: () => {
                      alert("Successfully applied!");
                    },
                    onError: (err: any) => {
                      alert(err.response?.data?.message || err.message || "Failed to apply");
                    }
                  });
                }} 
                disabled={participateMutation.isPending}
                style={{ marginTop: theme.spacing.lg }} 
              />
            </View>
          )}

        </ScrollView>
      </SafeAreaView>
    </ProfileGate>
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
    backgroundColor: 'transparent',
  },
  backBtn: {
    padding: theme.spacing.sm,
    marginLeft: -theme.spacing.sm,
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    padding: theme.spacing.xl,
    paddingTop: 0,
    paddingBottom: 100,
  },
  heroCard: {
    height: 180,
    borderRadius: theme.borderRadius.xl,
    overflow: 'hidden',
    marginBottom: theme.spacing.lg,
    justifyContent: 'flex-end',
  },
  heroContent: {
    padding: theme.spacing.lg,
  },
  heroBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.9)',
    alignSelf: 'flex-start',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: 4,
    borderRadius: theme.borderRadius.sm,
    marginBottom: theme.spacing.sm,
  },
  heroTitle: {
    textShadowColor: 'rgba(255, 255, 255, 0.5)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 4,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: theme.borderRadius.lg,
    padding: theme.spacing.lg,
    marginBottom: theme.spacing.lg,
    borderWidth: 1,
    borderColor: colors.border,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    paddingBottom: theme.spacing.sm,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: theme.spacing.md,
    flexWrap: 'wrap',
    gap: theme.spacing.md,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F1F5F9',
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.borderRadius.sm,
  },
  metaText: {
    marginLeft: 4,
  },
  fieldContainer: {
    marginBottom: theme.spacing.md,
  },
  fieldLabel: {
    marginBottom: 4,
  },
  fieldDesc: {
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.white,
  },
});
