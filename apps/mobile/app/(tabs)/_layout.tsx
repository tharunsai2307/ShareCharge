import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useAppStore } from '../../src/store/useAppStore';
import { themePalettes } from '../../src/theme/colors';

export default function TabsLayout() {
  const activeMode = useAppStore((s) => s.activeMode);
  const scheme = useAppStore((s) => s.colorScheme);
  const colors = themePalettes[scheme];

  const isHost = activeMode === 'HOST';

  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.card },
        headerShadowVisible: false,
        headerTintColor: colors.text,
        tabBarStyle: {
          backgroundColor: colors.card,
          borderTopColor: colors.border,
          height: 60,
          paddingBottom: 6,
          paddingTop: 6
        },
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontSize: 11, fontWeight: '600' }
      }}
    >
      <Tabs.Screen
        name="discover"
        options={{
          title: 'Explore',
          href: isHost ? null : '/(tabs)/discover',
          tabBarIcon: ({ color, size }) => <Ionicons name="compass-outline" size={size} color={color} />
        }}
      />
      <Tabs.Screen
        name="bookings"
        options={{
          title: 'Sessions',
          href: isHost ? null : '/(tabs)/bookings',
          tabBarIcon: ({ color, size }) => <Ionicons name="flash-outline" size={size} color={color} />
        }}
      />
      <Tabs.Screen
        name="host-stations"
        options={{
          title: 'Chargers',
          href: isHost ? '/(tabs)/host-stations' : null,
          tabBarIcon: ({ color, size }) => <Ionicons name="hardware-chip-outline" size={size} color={color} />
        }}
      />
      <Tabs.Screen
        name="host-bookings"
        options={{
          title: 'Requests',
          href: isHost ? '/(tabs)/host-bookings' : null,
          tabBarIcon: ({ color, size }) => <Ionicons name="calendar-outline" size={size} color={color} />
        }}
      />
      <Tabs.Screen
        name="host-earnings"
        options={{
          title: 'Earnings',
          href: isHost ? '/(tabs)/host-earnings' : null,
          tabBarIcon: ({ color, size }) => <Ionicons name="wallet-outline" size={size} color={color} />
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: 'Account',
          tabBarIcon: ({ color, size }) => <Ionicons name="person-outline" size={size} color={color} />
        }}
      />
    </Tabs>
  );
}
