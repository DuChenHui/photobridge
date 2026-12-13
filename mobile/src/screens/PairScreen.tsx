import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { normalizeBaseUrl, pairWithComputer, parsePairingPayload } from '../api';
import { colors, radii } from '../theme';
import type { Connection, PairingPayload } from '../types';

type Props = {
  onPaired: (connection: Connection) => Promise<void>;
};

export function PairScreen({ onPaired }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<'scan' | 'manual'>('scan');
  const [manualUrl, setManualUrl] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const scanLocked = useRef(false);

  async function connect(payload: PairingPayload) {
    setBusy(true);
    setError('');
    try {
      const connection = await pairWithComputer(payload, getDeviceName());
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await onPaired(connection);
    } catch (reason) {
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      setError(reason instanceof Error ? reason.message : '配对失败，请重试。');
      scanLocked.current = false;
    } finally {
      setBusy(false);
    }
  }

  async function handleBarcode(result: { data: string }) {
    if (scanLocked.current || busy) {
      return;
    }
    scanLocked.current = true;
    try {
      const payload = parsePairingPayload(result.data);
      await connect(payload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '二维码无法识别。');
      scanLocked.current = false;
    }
  }

  async function handleManualConnect() {
    try {
      const payload: PairingPayload = {
        baseUrl: normalizeBaseUrl(manualUrl),
        pairCode: manualCode.trim().toUpperCase(),
      };
      if (!payload.pairCode) {
        throw new Error('请输入电脑端显示的配对码。');
      }
      await connect(payload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '请检查地址和配对码。');
    }
  }

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <View style={styles.brandMark}>
              <View style={styles.brandLens} />
            </View>
            <View>
              <Text style={styles.brand}>PhotoBridge</Text>
              <Text style={styles.brandSub}>手机与电脑 · 局域网直传</Text>
            </View>
          </View>

          <View style={styles.intro}>
            <Text style={styles.eyebrow}>连接新电脑</Text>
            <Text style={styles.title}>扫描电脑上的配对码</Text>
            <Text style={styles.description}>
              两台设备需连接同一个 Wi-Fi。配对后，拍照会自动保存到电脑并按日期归档。
            </Text>
          </View>

          <View style={styles.modeSwitch}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode('scan');
                setError('');
              }}
              style={[styles.modeButton, mode === 'scan' && styles.modeButtonActive]}
            >
              <Ionicons
                name="qr-code-outline"
                size={17}
                color={mode === 'scan' ? colors.ink : '#A9B8B2'}
              />
              <Text style={[styles.modeText, mode === 'scan' && styles.modeTextActive]}>
                扫码连接
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setMode('manual');
                setError('');
              }}
              style={[styles.modeButton, mode === 'manual' && styles.modeButtonActive]}
            >
              <Ionicons
                name="keypad-outline"
                size={17}
                color={mode === 'manual' ? colors.ink : '#A9B8B2'}
              />
              <Text style={[styles.modeText, mode === 'manual' && styles.modeTextActive]}>
                手动输入
              </Text>
            </Pressable>
          </View>

          {mode === 'scan' ? (
            <View style={styles.scannerShell}>
              {!permission ? (
                <View style={styles.permissionState}>
                  <ActivityIndicator color={colors.coral} />
                </View>
              ) : !permission.granted ? (
                <View style={styles.permissionState}>
                  <Ionicons name="camera-outline" size={30} color={colors.lime} />
                  <Text style={styles.permissionTitle}>需要相机权限</Text>
                  <Text style={styles.permissionText}>扫码和拍照都只在你主动使用时启动相机。</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={requestPermission}
                    style={styles.primaryButton}
                  >
                    <Ionicons name="camera" size={18} color={colors.white} />
                    <Text style={styles.primaryButtonText}>允许使用相机</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <CameraView
                    style={StyleSheet.absoluteFill}
                    facing="back"
                    barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                    onBarcodeScanned={busy ? undefined : handleBarcode}
                  />
                  <View pointerEvents="none" style={styles.scanShade}>
                    <View style={styles.scanFrame}>
                      <View style={[styles.corner, styles.cornerTopLeft]} />
                      <View style={[styles.corner, styles.cornerTopRight]} />
                      <View style={[styles.corner, styles.cornerBottomLeft]} />
                      <View style={[styles.corner, styles.cornerBottomRight]} />
                    </View>
                    <Text style={styles.scanHint}>
                      {busy ? '正在连接电脑…' : '将电脑端二维码放入取景框'}
                    </Text>
                  </View>
                  {busy ? (
                    <View style={styles.busyOverlay}>
                      <ActivityIndicator color={colors.white} size="large" />
                    </View>
                  ) : null}
                </>
              )}
            </View>
          ) : (
            <View style={styles.manualPanel}>
              <Field
                label="电脑地址"
                icon="desktop-outline"
                value={manualUrl}
                onChangeText={setManualUrl}
                placeholder="192.168.1.10:47821"
                keyboardType="url"
              />
              <Field
                label="配对码"
                icon="key-outline"
                value={manualCode}
                onChangeText={(value) => setManualCode(value.toUpperCase())}
                placeholder="例如 A1B2-C3D4"
                autoCapitalize="characters"
              />
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={handleManualConnect}
                style={({ pressed }) => [
                  styles.primaryButton,
                  styles.manualButton,
                  pressed && styles.primaryButtonPressed,
                  busy && styles.disabled,
                ]}
              >
                {busy ? (
                  <ActivityIndicator color={colors.white} size="small" />
                ) : (
                  <Ionicons name="link-outline" size={18} color={colors.white} />
                )}
                <Text style={styles.primaryButtonText}>{busy ? '正在连接' : '连接电脑'}</Text>
              </Pressable>
            </View>
          )}

          {error ? (
            <View style={styles.errorBar}>
              <Ionicons name="alert-circle-outline" size={18} color={colors.coral} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.tipRow}>
            <Ionicons name="shield-checkmark-outline" size={17} color={colors.teal} />
            <Text style={styles.tipText}>
              照片只在本机局域网内传输，不经过云端。电脑端可随时撤销已配对设备。
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({
  label,
  icon,
  ...inputProps
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
} & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.inputShell}>
        <Ionicons name={icon} size={18} color={colors.textMuted} />
        <TextInput
          {...inputProps}
          autoCorrect={false}
          placeholderTextColor="#7F8E88"
          style={styles.input}
        />
      </View>
    </View>
  );
}

function getDeviceName() {
  const os = Platform.OS === 'ios' ? 'iPhone' : 'Android';
  return `${os} 手机`;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  safeArea: {
    flex: 1,
    backgroundColor: colors.ink,
  },
  page: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 28,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  brandMark: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radii.medium,
    backgroundColor: colors.coral,
  },
  brandLens: {
    width: 18,
    height: 18,
    borderWidth: 3,
    borderColor: colors.white,
    borderRadius: 9,
  },
  brand: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: 0,
  },
  brandSub: {
    marginTop: 2,
    color: '#91A39C',
    fontSize: 11,
    fontWeight: '600',
  },
  intro: {
    marginTop: 34,
    marginBottom: 22,
  },
  eyebrow: {
    color: colors.lime,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.4,
  },
  title: {
    marginTop: 9,
    color: colors.white,
    fontSize: 30,
    lineHeight: 38,
    fontWeight: '800',
    letterSpacing: 0,
  },
  description: {
    marginTop: 10,
    maxWidth: 360,
    color: '#A8B6B0',
    fontSize: 14,
    lineHeight: 22,
  },
  modeSwitch: {
    flexDirection: 'row',
    padding: 4,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: colors.inkRaised,
    borderRadius: radii.medium,
    backgroundColor: '#0B120F',
  },
  modeButton: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: radii.small,
  },
  modeButtonActive: {
    backgroundColor: colors.lime,
  },
  modeText: {
    color: '#A9B8B2',
    fontSize: 13,
    fontWeight: '700',
  },
  modeTextActive: {
    color: colors.ink,
  },
  scannerShell: {
    height: 320,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#31413B',
    borderRadius: radii.medium,
    backgroundColor: '#070C0A',
  },
  permissionState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    gap: 10,
  },
  permissionTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
  },
  permissionText: {
    marginBottom: 8,
    color: '#99AAA3',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  scanShade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(8, 13, 11, 0.18)',
  },
  scanFrame: {
    width: 210,
    height: 210,
  },
  corner: {
    position: 'absolute',
    width: 34,
    height: 34,
    borderColor: colors.lime,
  },
  cornerTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 8,
  },
  cornerTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 8,
  },
  cornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 8,
  },
  cornerBottomRight: {
    right: 0,
    bottom: 0,
    borderRightWidth: 4,
    borderBottomWidth: 4,
    borderBottomRightRadius: 8,
  },
  scanHint: {
    position: 'absolute',
    bottom: 28,
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
    textShadowColor: '#000000',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 5,
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.overlay,
  },
  manualPanel: {
    gap: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.inkRaised,
    borderRadius: radii.medium,
    backgroundColor: colors.inkSoft,
  },
  field: {
    gap: 8,
  },
  fieldLabel: {
    color: '#B9C6C1',
    fontSize: 12,
    fontWeight: '700',
  },
  inputShell: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: '#34453E',
    borderRadius: radii.small,
    backgroundColor: '#0C1411',
  },
  input: {
    flex: 1,
    color: colors.white,
    fontSize: 15,
  },
  primaryButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 18,
    borderRadius: radii.medium,
    backgroundColor: colors.coral,
  },
  primaryButtonPressed: {
    backgroundColor: colors.coralPressed,
  },
  manualButton: {
    marginTop: 2,
  },
  primaryButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  errorBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: 'rgba(244, 91, 63, 0.42)',
    borderRadius: radii.small,
    backgroundColor: 'rgba(244, 91, 63, 0.12)',
  },
  errorText: {
    flex: 1,
    color: '#FFC0B3',
    fontSize: 12,
    lineHeight: 18,
  },
  tipRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: 20,
    paddingHorizontal: 2,
  },
  tipText: {
    flex: 1,
    color: '#82938C',
    fontSize: 11,
    lineHeight: 17,
  },
  disabled: {
    opacity: 0.58,
  },
});
