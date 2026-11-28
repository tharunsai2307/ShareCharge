import { useEffect } from 'react';
import { Stack } from 'expo-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StatusBar } from 'expo-status-bar';
import { mobileApi } from '../src/lib/api';
import { initializeAndroidNotifications } from '../src/services/androidNative';
import { useAppStore } from '../src/store/useAppStore';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      staleTime: 15000,
      refetchInterval: 60000,
      refetchIntervalInBackground: false,
      refetchOnReconnect: true
    }
  }
});

export default function RootLayout() {
  const colorScheme = useAppStore((s) => s.colorScheme);
  const token = useAppStore((s) => s.token);

  useEffect(() => {
    initializeAndroidNotifications()
      .then((pushToken) => {
        if (pushToken && token) {
          return mobileApi.request('/auth/push-token', {
            method: 'POST',
            body: JSON.stringify({ expoPushToken: pushToken })
          });
        }
        return null;
      })
      .catch(() => {});
  }, [token]);

  return (
    <QueryClientProvider client={queryClient}>
      <StatusBar style={colorScheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="index" />
        <Stack.Screen name="(auth)/login" />
        <Stack.Screen name="(auth)/register" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="charger/[id]" />
        <Stack.Screen name="session/[id]" />
        <Stack.Screen name="qr-scanner" />
      </Stack>
    </QueryClientProvider>
  );
}
