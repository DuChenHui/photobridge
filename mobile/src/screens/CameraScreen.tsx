import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type CameraType, type FlashMode } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { checkConnection, uploadPhoto } from '../api';
import { loadPreferences, savePreferences } from '../storage';
import { colors, radii } from '../theme';
import type { Connection, PendingPhoto, UploadResult } from '../types';
import { QuestionCropScreen } from './QuestionCropScreen';

type Props = {
  connection: Connection;
  onUnpair: () => Promise<void>;
};

type SendState = 'idle' | 'sending' | 'done' | 'error';

export function CameraScreen({ connection, onUnpair }: Props) {
  const cameraRef = useRef<CameraView>(null);
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>('back');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [cameraReady, setCameraReady] = useState(false);
  const [connected, setConnected] = useState<boolean | null>(null);
  const [sendState, setSendState] = useState<SendState>('idle');
  const [lastPhoto, setLastPhoto] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<UploadResult | null>(null);
  const [pending, setPending] = useState<PendingPhoto | null>(null);
  const [cropPhoto, setCropPhoto] = useState<PendingPhoto | null>(null);
  const [questionMode, setQuestionMode] = useState(false);
  const [confirmBeforeSend, setConfirmBeforeSend] = useState(true);
  const [silentShutter, setSilentShutter] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [message, setMessage] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const refreshConnection = useCallback(async () => {
    const online = await checkConnection(connection);
    setConnected(online);
    return online;
  }, [connection]);

  useEffect(() => {
    refreshConnection();
    const timer = setInterval(refreshConnection, 6000);
    return () => clearInterval(timer);
  }, [refreshConnection]);

  useEffect(() => {
    loadPreferences().then((preferences) => {
      setQuestionMode(preferences.questionMode);
      setConfirmBeforeSend(preferences.confirmBeforeSend);
      setSilentShutter(preferences.silentShutter);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) {
        clearTimeout(toastTimer.current);
      }
    };
  }, []);

  function showToast(text: string, duration = 2400) {
    setMessage(text);
    if (toastTimer.current) {
      clearTimeout(toastTimer.current);
    }
    toastTimer.current = setTimeout(() => setMessage(''), duration);
  }

  async function sendPhoto(photo: PendingPhoto) {
    setPending(null);
    setSendState('sending');
    setLastPhoto(photo.uri);
    try {
      const online = await refreshConnection();
      if (!online) {
        throw new Error('电脑端当前不可达，请确认两端在同一 Wi-Fi。');
      }
      const result = await uploadPhoto(connection, photo);
      setLastResult(result);
      setSendState('done');
      setConnected(true);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      showToast(result.clipboard ? '照片已归档，并复制到电脑剪贴板' : '照片已保存到电脑');
    } catch (reason) {
      setSendState('error');
      setPending(photo);
      setConnected(false);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      showToast(reason instanceof Error ? reason.message : '发送失败，请重试', 3600);
    }
  }

  async function takePhoto() {
    if (!cameraReady || sendState === 'sending' || !cameraRef.current) {
      return;
    }
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const picture = await cameraRef.current.takePictureAsync({
        quality: 0.9,
        skipProcessing: false,
        shutterSound: !silentShutter,
      });
      if (!picture?.uri) {
        throw new Error('相机没有返回照片。');
      }
      const nextPhoto: PendingPhoto = {
        uri: picture.uri,
        capturedAt: new Date().toISOString(),
        width: picture.width,
        height: picture.height,
        mimeType: 'image/jpeg',
        fileName: `photo-${Date.now()}.jpg`,
      };
      if (questionMode) {
        setCropPhoto(nextPhoto);
        return;
      }
      await sendPhoto(nextPhoto);
    } catch (reason) {
      setSendState('error');
      showToast(reason instanceof Error ? reason.message : '拍照失败，请重试');
    }
  }

  async function importPhoto() {
    if (sendState === 'sending') {
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: false,
      quality: 0.92,
      exif: false,
    });
    if (result.canceled || !result.assets[0]) {
      return;
    }
    const asset = result.assets[0];
    const capturedAt = new Date().toISOString();
    const normalized = await manipulateAsync(asset.uri, [], {
      compress: 0.92,
      format: SaveFormat.JPEG,
    });
    const nextPhoto: PendingPhoto = {
      uri: normalized.uri,
      capturedAt,
      width: normalized.width,
      height: normalized.height,
      mimeType: 'image/jpeg',
      fileName: `import-${Date.now()}.jpg`,
    };
    if (questionMode) {
      setCropPhoto(nextPhoto);
      return;
    }
    await sendPhoto(nextPhoto);
  }

  async function persistPreferences(next: {
    questionMode?: boolean;
    confirmBeforeSend?: boolean;
    silentShutter?: boolean;
  }) {
    const preferences = {
      questionMode: next.questionMode ?? questionMode,
      confirmBeforeSend: next.confirmBeforeSend ?? confirmBeforeSend,
      silentShutter: next.silentShutter ?? silentShutter,
    };
    setQuestionMode(preferences.questionMode);
    setConfirmBeforeSend(preferences.confirmBeforeSend);
    setSilentShutter(preferences.silentShutter);
    await savePreferences(preferences);
  }

  async function unpair() {
    Alert.alert('断开这台电脑？', '本机保存的配对信息会被移除，再次使用需要重新扫码。', [
      { text: '取消', style: 'cancel' },
      {
        text: '断开',
        style: 'destructive',
        onPress: () => {
          onUnpair();
        },
      },
    ]);
  }

  if (!permission) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator color={colors.coral} size="large" />
      </View>
    );
  }

  if (!permission.granted) {
    return (
      <View style={[styles.centered, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
        <View style={styles.permissionCard}>
          <Ionicons name="camera-outline" size={34} color={colors.teal} />
          <Text style={styles.permissionTitle}>相机尚未启用</Text>
          <Text style={styles.permissionCopy}>允许相机权限后即可拍照并自动发送到电脑。</Text>
          <Pressable
            accessibilityRole="button"
            onPress={requestPermission}
            style={styles.permissionButton}
          >
            <Text style={styles.permissionButtonText}>允许使用相机</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={unpair} style={styles.textButton}>
            <Text style={styles.textButtonLabel}>重新配对电脑</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (cropPhoto) {
    return (
      <QuestionCropScreen
        photo={cropPhoto}
        confirmBeforeSend={confirmBeforeSend}
        sending={sendState === 'sending'}
        onCancel={() => setCropPhoto(null)}
        onConfirm={async (croppedPhoto) => {
          setCropPhoto(null);
          await sendPhoto(croppedPhoto);
        }}
      />
    );
  }

  return (
    <View style={styles.root}>
      <CameraView
        ref={cameraRef}
        style={StyleSheet.absoluteFill}
        facing={facing}
        flash={flash}
        onCameraReady={() => setCameraReady(true)}
      />
      <View pointerEvents="none" style={styles.vignette} />

      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
        <View style={styles.connectionPill}>
          <View
            style={[
              styles.statusDot,
              connected === false ? styles.statusDotOffline : styles.statusDotOnline,
            ]}
          />
          <View style={styles.connectionCopy}>
            <Text style={styles.connectionName} numberOfLines={1}>
              {connection.desktopName}
            </Text>
            <Text style={styles.connectionState}>
              {connected === null ? '正在检查连接' : connected ? '局域网已连接' : '等待电脑响应'}
            </Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="断开电脑"
          onPress={unpair}
          style={styles.roundButton}
        >
          <Ionicons name="log-out-outline" size={20} color={colors.white} />
        </Pressable>
      </View>

      <View style={[styles.headToolRow, { top: insets.top + 64 }]}>
        <View style={styles.modeSwitch}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="普通拍照模式"
            onPress={() => persistPreferences({ questionMode: false })}
            style={[styles.modeButton, !questionMode && styles.modeButtonActive]}
          >
            <Ionicons
              name="camera-outline"
              size={15}
              color={!questionMode ? colors.ink : '#AFBDB7'}
            />
            <Text style={[styles.modeText, !questionMode && styles.modeTextActive]}>普通</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="题目框选模式"
            onPress={() => persistPreferences({ questionMode: true })}
            style={[styles.modeButton, questionMode && styles.modeButtonActive]}
          >
            <Ionicons
              name="scan-outline"
              size={15}
              color={questionMode ? colors.ink : '#AFBDB7'}
            />
            <Text style={[styles.modeText, questionMode && styles.modeTextActive]}>题目</Text>
          </Pressable>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="打开拍照设置"
          onPress={() => setSettingsOpen(true)}
          style={styles.modeSettingsButton}
        >
          <Ionicons name="options-outline" size={19} color={colors.white} />
        </Pressable>
      </View>

      <View style={[styles.sideTools, { top: insets.top + 116 }]}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="切换闪光灯"
          onPress={() => setFlash((current) => (current === 'off' ? 'on' : 'off'))}
          style={[styles.roundButton, flash === 'on' && styles.roundButtonActive]}
        >
          <Ionicons
            name={flash === 'on' ? 'flash' : 'flash-off-outline'}
            size={20}
            color={flash === 'on' ? colors.ink : colors.white}
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="切换前后摄像头"
          onPress={() => {
            setCameraReady(false);
            setFacing((current) => (current === 'back' ? 'front' : 'back'));
          }}
          style={styles.roundButton}
        >
          <Ionicons name="camera-reverse-outline" size={22} color={colors.white} />
        </Pressable>
      </View>

      {message ? (
        <View style={[styles.toast, sendState === 'error' && styles.toastError]}>
          <Ionicons
            name={sendState === 'error' ? 'alert-circle-outline' : 'checkmark-circle'}
            size={18}
            color={sendState === 'error' ? '#FFD3CB' : colors.lime}
          />
          <Text style={styles.toastText}>{message}</Text>
          {pending ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => sendPhoto(pending)}
              style={styles.retryButton}
            >
              <Text style={styles.retryText}>重试</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <View style={[styles.bottomPanel, { paddingBottom: Math.max(insets.bottom, 18) }]}>
        <View style={styles.bottomMeta}>
          <Text style={styles.metaLabel}>{questionMode ? '题目模式' : '自动归档'}</Text>
          <Text style={styles.metaValue}>
            {questionMode
              ? confirmBeforeSend
                ? '框选后确认'
                : '松手即发送'
              : '年 / 月 / 日'}
          </Text>
        </View>

        <View style={styles.captureRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="从相册选择"
            onPress={importPhoto}
            style={styles.thumbButton}
          >
            {lastPhoto ? (
              <Image source={{ uri: lastPhoto }} style={styles.thumb} />
            ) : (
              <Ionicons name="images-outline" size={22} color={colors.white} />
            )}
            <View style={styles.thumbBadge}>
              <Ionicons name="add" size={12} color={colors.white} />
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="拍照并发送"
            onPress={takePhoto}
            disabled={sendState === 'sending' || !cameraReady}
            style={({ pressed }) => [
              styles.shutterOuter,
              pressed && styles.shutterPressed,
              (sendState === 'sending' || !cameraReady) && styles.shutterDisabled,
            ]}
          >
            <View style={styles.shutterInner}>
              {sendState === 'sending' ? (
                <ActivityIndicator color={colors.ink} />
              ) : (
                <Ionicons name="camera" size={29} color={colors.ink} />
              )}
            </View>
          </Pressable>

          <View style={styles.clipboardBox}>
            <Ionicons
              name={lastResult?.clipboard ? 'clipboard' : 'clipboard-outline'}
              size={20}
              color={lastResult?.clipboard ? colors.teal : '#A5B3AD'}
            />
            <Text style={styles.clipboardText}>
              {lastResult?.clipboard ? '已到剪贴板' : '自动复制'}
            </Text>
          </View>
        </View>
      </View>

      {settingsOpen ? (
        <View style={styles.settingsBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="关闭设置"
            onPress={() => setSettingsOpen(false)}
            style={StyleSheet.absoluteFill}
          />
          <View style={styles.settingsCard}>
            <View style={styles.settingsHeader}>
              <View>
                <Text style={styles.settingsTitle}>拍照设置</Text>
                <Text style={styles.settingsSubtitle}>题目模式行为</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="关闭设置"
                onPress={() => setSettingsOpen(false)}
                style={styles.settingsClose}
              >
                <Ionicons name="close" size={20} color={colors.white} />
              </Pressable>
            </View>
            <View style={styles.settingsRow}>
              <View style={styles.settingsCopy}>
                <Text style={styles.settingsRowTitle}>框选后需要确认</Text>
                <Text style={styles.settingsRowText}>
                  开启时可以继续移动或缩放选框；关闭后松手即裁剪并发送。
                </Text>
              </View>
              <Switch
                accessibilityLabel="框选后需要确认"
                value={confirmBeforeSend}
                onValueChange={(value) => persistPreferences({ confirmBeforeSend: value })}
                trackColor={{ false: '#46544E', true: colors.teal }}
                thumbColor={colors.white}
              />
            </View>
            <View style={styles.settingsRow}>
              <View style={styles.settingsCopy}>
                <Text style={styles.settingsRowTitle}>拍照静音</Text>
                <Text style={styles.settingsRowText}>
                  开启后拍照不播放系统快门声，适用于会议、课堂等安静环境。
                </Text>
              </View>
              <Switch
                accessibilityLabel="拍照静音"
                value={silentShutter}
                onValueChange={(value) => persistPreferences({ silentShutter: value })}
                trackColor={{ false: '#46544E', true: colors.teal }}
                thumbColor={colors.white}
              />
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setSettingsOpen(false)}
              style={styles.settingsDone}
            >
              <Text style={styles.settingsDoneText}>完成</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#000000',
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    backgroundColor: colors.ink,
  },
  permissionCard: {
    width: '100%',
    maxWidth: 420,
    alignItems: 'center',
    gap: 12,
    padding: 28,
    borderWidth: 1,
    borderColor: colors.inkRaised,
    borderRadius: radii.medium,
    backgroundColor: colors.inkSoft,
  },
  permissionTitle: {
    color: colors.white,
    fontSize: 22,
    fontWeight: '800',
  },
  permissionCopy: {
    color: '#A6B5AF',
    fontSize: 13,
    lineHeight: 20,
    textAlign: 'center',
  },
  permissionButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'stretch',
    marginTop: 8,
    borderRadius: radii.medium,
    backgroundColor: colors.coral,
  },
  permissionButtonText: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '800',
  },
  textButton: {
    padding: 8,
  },
  textButtonLabel: {
    color: colors.teal,
    fontSize: 12,
    fontWeight: '700',
  },
  vignette: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.08)',
  },
  topBar: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  connectionPill: {
    maxWidth: '76%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
    borderRadius: radii.medium,
    backgroundColor: 'rgba(11, 18, 15, 0.78)',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  statusDotOnline: {
    backgroundColor: colors.teal,
  },
  statusDotOffline: {
    backgroundColor: colors.coral,
  },
  connectionCopy: {
    flexShrink: 1,
  },
  connectionName: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
  connectionState: {
    marginTop: 1,
    color: '#B2C0BA',
    fontSize: 10,
  },
  roundButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 21,
    backgroundColor: 'rgba(11, 18, 15, 0.72)',
  },
  roundButtonActive: {
    backgroundColor: colors.lime,
  },
  headToolRow: {
    position: 'absolute',
    right: 16,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  modeSwitch: {
    flexDirection: 'row',
    padding: 3,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.18)',
    borderRadius: radii.medium,
    backgroundColor: 'rgba(11,18,15,0.76)',
  },
  modeButton: {
    minWidth: 65,
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: radii.small,
  },
  modeButtonActive: {
    backgroundColor: colors.lime,
  },
  modeText: {
    color: '#AFBDB7',
    fontSize: 11,
    fontWeight: '800',
  },
  modeTextActive: {
    color: colors.ink,
  },
  modeSettingsButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.22)',
    borderRadius: 20,
    backgroundColor: 'rgba(11,18,15,0.76)',
  },
  sideTools: {
    position: 'absolute',
    right: 16,
    gap: 10,
  },
  toast: {
    position: 'absolute',
    right: 16,
    bottom: 170,
    left: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingVertical: 11,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderColor: 'rgba(216, 237, 120, 0.35)',
    borderRadius: radii.medium,
    backgroundColor: 'rgba(16, 24, 21, 0.94)',
  },
  toastError: {
    borderColor: 'rgba(244, 91, 63, 0.5)',
  },
  toastText: {
    flex: 1,
    color: colors.white,
    fontSize: 12,
    lineHeight: 17,
    fontWeight: '600',
  },
  retryButton: {
    paddingVertical: 7,
    paddingHorizontal: 10,
    borderRadius: radii.small,
    backgroundColor: colors.coral,
  },
  retryText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '800',
  },
  bottomPanel: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    paddingTop: 15,
    paddingHorizontal: 18,
    backgroundColor: 'rgba(8, 13, 11, 0.80)',
  },
  bottomMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 5,
    marginBottom: 9,
  },
  metaLabel: {
    color: '#9DADA6',
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  metaValue: {
    color: '#D8E1DD',
    fontSize: 11,
    fontWeight: '700',
  },
  captureRow: {
    minHeight: 108,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  thumbButton: {
    width: 50,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.24)',
    borderRadius: radii.medium,
    backgroundColor: 'rgba(255,255,255,0.10)',
  },
  thumb: {
    width: '100%',
    height: '100%',
    borderRadius: radii.small,
  },
  thumbBadge: {
    position: 'absolute',
    right: -5,
    bottom: -5,
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.ink,
    borderRadius: 10,
    backgroundColor: colors.coral,
  },
  shutterOuter: {
    width: 82,
    height: 82,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: colors.white,
    borderRadius: 41,
  },
  shutterInner: {
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 32,
    backgroundColor: colors.white,
  },
  shutterPressed: {
    transform: [{ scale: 0.95 }],
  },
  shutterDisabled: {
    opacity: 0.52,
  },
  clipboardBox: {
    width: 62,
    alignItems: 'center',
    gap: 5,
  },
  clipboardText: {
    color: '#B6C4BE',
    fontSize: 9,
    fontWeight: '700',
    textAlign: 'center',
  },
  settingsBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 30,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 22,
    backgroundColor: 'rgba(4,8,6,0.76)',
  },
  settingsCard: {
    width: '100%',
    maxWidth: 420,
    padding: 18,
    borderWidth: 1,
    borderColor: '#35463E',
    borderRadius: radii.medium,
    backgroundColor: colors.inkSoft,
  },
  settingsHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 16,
  },
  settingsTitle: {
    color: colors.white,
    fontSize: 20,
    fontWeight: '800',
  },
  settingsSubtitle: {
    marginTop: 3,
    color: '#91A39C',
    fontSize: 10,
    fontWeight: '600',
  },
  settingsClose: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },
  settingsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 22,
    padding: 14,
    borderWidth: 1,
    borderColor: '#35463E',
    borderRadius: radii.medium,
    backgroundColor: colors.ink,
  },
  settingsCopy: {
    flex: 1,
  },
  settingsRowTitle: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '800',
  },
  settingsRowText: {
    marginTop: 4,
    color: '#99AAA3',
    fontSize: 10,
    lineHeight: 16,
  },
  settingsDone: {
    minHeight: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    borderRadius: radii.medium,
    backgroundColor: colors.lime,
  },
  settingsDoneText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
});
