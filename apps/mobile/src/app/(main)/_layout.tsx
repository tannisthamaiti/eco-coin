import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { theme } from '../../styles/theme';
import { useUserProfiles } from '../../hooks/useUser';
import { useProfileStore } from '../../store/profileStore';

export default function MainLayout() {
  const { data } = useUserProfiles();
  const { activeProfileId } = useProfileStore();

  const profiles = data?.profiles || [];
  const selectedProfile = activeProfileId 
    ? profiles.find(p => p.accountId === activeProfileId) || profiles[0]
    : profiles[0];

  const isAdmin = selectedProfile?.role === 'ADMIN';

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textSecondary,
        tabBarStyle: {
          backgroundColor: theme.colors.background,
          borderTopColor: theme.colors.border,
          elevation: 0,
          shadowOpacity: 0,
        },
        tabBarLabelStyle: {
          fontFamily: theme.typography.fontFamily.medium,
          fontSize: 12,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Profile',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="person-outline" size={size} color={color} />
          ),
        }}
      />
      
      {/* ADMIN TABS */}
      <Tabs.Screen
        name="admin/dashboard"
        options={{
          title: 'Dashboard',
          href: isAdmin ? '/(main)/admin/dashboard' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="grid-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="admin/users"
        options={{
          title: 'Users',
          href: isAdmin ? '/(main)/admin/users' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="people-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="admin/recitations"
        options={{
          title: 'Recitations',
          href: isAdmin ? '/(main)/admin/recitations' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="mic-outline" size={size} color={color} />
          ),
        }}
      />

      {/* USER TABS */}
      <Tabs.Screen
        name="(user)/recitation"
        options={{
          title: 'Paani',
          href: !isAdmin ? '/(main)/(user)/recitation' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="water-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="(user)/events/index"
        options={{
          title: 'Events',
          href: !isAdmin ? '/(main)/(user)/events' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="calendar-outline" size={size} color={color} />
          ),
        }}
      />
      <Tabs.Screen
        name="(user)/events/[eventId]"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="(user)/activity"
        options={{
          title: 'Activity',
          href: !isAdmin ? '/(main)/(user)/activity' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="list-outline" size={size} color={color} />
          ),
        }}
      />
      {/* Hidden Screens */}
      <Tabs.Screen
        name="create-profile"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/activities"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/activities/create"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/services"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/events/index"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/events/[eventId]"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/events/[eventId]/participants"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/participations/[participationId]/index"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="admin/participations/[participationId]/[threadId]"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="(user)/participations/[participationId]/index"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="(user)/participations/[participationId]/[threadId]"
        options={{
          href: null,
        }}
      />
      <Tabs.Screen
        name="(shared)/votes/[id]"
        options={{
          href: null
        }}
      />

      {/* COMMON TAB */}
      <Tabs.Screen
        name="(shared)/vote"
        options={{
          title: 'Vote',
          href: '/(main)/(shared)/vote',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="podium-outline" size={size} color={color} />
          ),
        }}
      />
      
      {/* Benefits sits beside the wallet on purpose. The wallet answers "how
          much do I have", this answers "what does it get me", and for a
          household that reads little English the second question was buried
          under a scroll before it had a tab of its own. */}
      <Tabs.Screen
        name="(shared)/benefits"
        options={{
          title: 'Benefits',
          // A household thing. An officer has no tokens, so the tab would be
          // an empty screen for them.
          href: !isAdmin ? '/(main)/(shared)/benefits' : null,
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="gift-outline" size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="(shared)/wallet"
        options={{
          title: 'Wallet',
          tabBarIcon: ({ color, size }) => (
            <Ionicons name="wallet-outline" size={size} color={color} />
          ),
        }}
      />
    </Tabs>
  );
}
