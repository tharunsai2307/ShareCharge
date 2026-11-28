import { PermissionsAndroid, Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

export const CHARGING_LOCATION_TASK = 'chargeshare-active-session-location';

// Register background location task for active charging / arrival proximity on Android
TaskManager.defineTask(CHARGING_LOCATION_TASK, async ({ data, error }) => {
  if (error) return;
  if (data) {
    // Location updates during active trip/session can trigger arrival notifications
    const _locations = (data as { locations?: Location.LocationObject[] }).locations ?? [];
  }
});

export async function initializeAndroidNotifications(): Promise<string | null> {
  if (Platform.OS !== 'android') return null;

  await Notifications.setNotificationChannelAsync('charging-updates', {
    name: 'Charging & Booking Updates',
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: '#10B981'
  });

  await Notifications.setNotificationChannelAsync('session-foreground', {
    name: 'Active Charging Session',
    importance: Notifications.AndroidImportance.LOW
  });

  if (!Device.isDevice) return null;

  const { status: existing } = await Notifications.getPermissionsAsync();
  let finalStatus = existing;
  if (existing !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }
  if (finalStatus !== 'granted') return null;

  try {
    const tokenRes = await Notifications.getExpoPushTokenAsync();
    return tokenRes.data;
  } catch {
    return null;
  }
}

export async function startAndroidSessionTracking(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  const fg = await Location.requestForegroundPermissionsAsync();
  if (fg.status !== 'granted') return false;

  const bg = await Location.requestBackgroundPermissionsAsync().catch(() => ({ status: 'denied' }));
  if (bg.status === 'granted') {
    const started = await Location.hasStartedLocationUpdatesAsync(CHARGING_LOCATION_TASK).catch(
      () => false
    );
    if (!started) {
      await Location.startLocationUpdatesAsync(CHARGING_LOCATION_TASK, {
        accuracy: Location.Accuracy.Balanced,
        timeInterval: 30000,
        distanceInterval: 100,
        foregroundService: {
          notificationTitle: 'ChargeShare Session Active',
          notificationBody: 'Monitoring EV charging progress and station proximity',
          notificationColor: '#10B981'
        }
      });
    }
    return true;
  }
  return false;
}

export async function stopAndroidSessionTracking(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const started = await Location.hasStartedLocationUpdatesAsync(CHARGING_LOCATION_TASK).catch(
    () => false
  );
  if (started) {
    await Location.stopLocationUpdatesAsync(CHARGING_LOCATION_TASK);
  }
}

export async function requestAndroidBluetoothPermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return false;
  if (Number(Platform.Version) >= 31) {
    const grants = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
    ]);
    return (
      grants[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN] === PermissionsAndroid.RESULTS.GRANTED &&
      grants[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] === PermissionsAndroid.RESULTS.GRANTED
    );
  }
  const fine = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
  );
  return fine === PermissionsAndroid.RESULTS.GRANTED;
}

export async function scanNearbyBleChargers(): Promise<
  Array<{ id: string; name: string; rssi: number | null }>
> {
  const granted = await requestAndroidBluetoothPermissions();
  if (!granted) {
    throw new Error('Android Bluetooth permissions are required to scan nearby smart EVSE units.');
  }

  try {
    const { BleManager } = await import('react-native-ble-plx');
    const manager = new BleManager();
    const discovered = new Map<string, { id: string; name: string; rssi: number | null }>();

    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        manager.stopDeviceScan();
        resolve();
      }, 3500);

      manager.startDeviceScan(null, null, (err, device) => {
        if (err) {
          clearTimeout(timer);
          manager.stopDeviceScan();
          resolve();
          return;
        }
        if (device && (device.name?.includes('ChargeShare') || device.name?.includes('CS-') || device.name)) {
          discovered.set(device.id, {
            id: device.id,
            name: device.name ?? 'Unnamed BLE Charger',
            rssi: device.rssi
          });
        }
      });
    });

    manager.destroy();
    return Array.from(discovered.values());
  } catch (err) {
    throw new Error(
      `BLE adapter unavailable on this device/emulator (${(err as Error).message}). Use physical Android hardware with Dev Client.`
    );
  }
}
