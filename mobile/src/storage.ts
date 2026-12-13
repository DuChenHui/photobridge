import AsyncStorage from '@react-native-async-storage/async-storage';

import type { Connection, MobilePreferences } from './types';

const CONNECTION_KEY = '@photobridge/connection/v1';
const PREFERENCES_KEY = '@photobridge/preferences/v1';
const DEFAULT_PREFERENCES: MobilePreferences = {
  questionMode: false,
  confirmBeforeSend: true,
  silentShutter: false,
};

export async function loadConnection(): Promise<Connection | null> {
  try {
    const raw = await AsyncStorage.getItem(CONNECTION_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<Connection>;
    if (!parsed.baseUrl || !parsed.token || !parsed.deviceId) {
      return null;
    }
    return {
      baseUrl: parsed.baseUrl.replace(/\/+$/, ''),
      token: parsed.token,
      deviceId: parsed.deviceId,
      desktopName: parsed.desktopName || '电脑',
    };
  } catch {
    return null;
  }
}

export async function saveConnection(connection: Connection): Promise<void> {
  await AsyncStorage.setItem(CONNECTION_KEY, JSON.stringify(connection));
}

export async function clearConnection(): Promise<void> {
  await AsyncStorage.removeItem(CONNECTION_KEY);
}

export async function loadPreferences(): Promise<MobilePreferences> {
  try {
    const raw = await AsyncStorage.getItem(PREFERENCES_KEY);
    if (!raw) {
      return DEFAULT_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<MobilePreferences>;
    return {
      questionMode:
        typeof parsed.questionMode === 'boolean'
          ? parsed.questionMode
          : DEFAULT_PREFERENCES.questionMode,
      confirmBeforeSend:
        typeof parsed.confirmBeforeSend === 'boolean'
          ? parsed.confirmBeforeSend
          : DEFAULT_PREFERENCES.confirmBeforeSend,
      silentShutter:
        typeof parsed.silentShutter === 'boolean'
          ? parsed.silentShutter
          : DEFAULT_PREFERENCES.silentShutter,
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export async function savePreferences(preferences: MobilePreferences): Promise<void> {
  await AsyncStorage.setItem(PREFERENCES_KEY, JSON.stringify(preferences));
}
