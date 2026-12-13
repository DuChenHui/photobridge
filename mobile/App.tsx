import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { CameraScreen } from './src/screens/CameraScreen';
import { PairScreen } from './src/screens/PairScreen';
import { loadConnection, clearConnection, saveConnection } from './src/storage';
import type { Connection } from './src/types';
import { colors } from './src/theme';

export default function App() {
  const [connection, setConnection] = useState<Connection | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadConnection()
      .then(setConnection)
      .finally(() => setReady(true));
  }, []);

  const handlePaired = useCallback(async (next: Connection) => {
    await saveConnection(next);
    setConnection(next);
  }, []);

  const handleUnpair = useCallback(async () => {
    await clearConnection();
    setConnection(null);
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      {!ready ? (
        <View style={styles.loading}>
          <View style={styles.mark}>
            <Text style={styles.markText}>P</Text>
          </View>
          <ActivityIndicator color={colors.coral} />
        </View>
      ) : connection ? (
        <CameraScreen connection={connection} onUnpair={handleUnpair} />
      ) : (
        <PairScreen onPaired={handlePaired} />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 24,
    backgroundColor: colors.ink,
  },
  mark: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 64,
    height: 64,
    borderRadius: 8,
    backgroundColor: colors.coral,
  },
  markText: {
    color: '#FFFFFF',
    fontSize: 34,
    fontWeight: '800',
  },
});
