import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, radii } from '../theme';
import type { PendingPhoto } from '../types';

type Props = {
  photo: PendingPhoto;
  confirmBeforeSend: boolean;
  sending: boolean;
  onCancel: () => void;
  onConfirm: (photo: PendingPhoto) => Promise<void>;
};

type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

type Point = {
  x: number;
  y: number;
};

type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

type GestureState =
  | { mode: 'new'; start: Point }
  | { mode: 'move'; start: Point; rect: Rect }
  | { mode: 'resize'; corner: Corner; rect: Rect };

const MIN_SELECTION_SIZE = 44;
const HANDLE_HIT_SIZE = 38;

export function QuestionCropScreen({
  photo,
  confirmBeforeSend,
  sending,
  onCancel,
  onConfirm,
}: Props) {
  const insets = useSafeAreaInsets();
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [selection, setSelectionState] = useState<Rect | null>(null);
  const [cropping, setCropping] = useState(false);
  const [error, setError] = useState('');
  const [autoSendPending, setAutoSendPending] = useState(false);
  const selectionRef = useRef<Rect | null>(null);
  const gestureRef = useRef<GestureState | null>(null);
  const autoSendTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  const confirmRef = useRef(confirmBeforeSend);
  const viewportRef = useRef(viewport);

  const busy = sending || cropping;
  busyRef.current = busy;
  confirmRef.current = confirmBeforeSend;
  viewportRef.current = viewport;

  const imageRect = useMemo(
    () => coverImageRect(viewport, photo.width, photo.height),
    [photo.height, photo.width, viewport],
  );
  const imageRectRef = useRef(imageRect);
  imageRectRef.current = imageRect;

  /*
   * The responder is created once. Selection changes only update state and refs,
   * so the active gesture cannot be replaced halfway through a drag.
   */
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !busyRef.current,
        onMoveShouldSetPanResponder: () => !busyRef.current,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: (event) => {
          clearAutoSendTimer();
          setAutoSendPending(false);
          setError('');
          const point = pointFromEvent(event.nativeEvent.pageX, event.nativeEvent.pageY);
          const current = selectionRef.current;
          const corner = current ? findNearbyCorner(point, current) : null;

          if (current && corner) {
            gestureRef.current = { mode: 'resize', corner, rect: current };
          } else if (current && isPointInsideRect(point.x, point.y, current)) {
            gestureRef.current = { mode: 'move', start: point, rect: current };
          } else {
            gestureRef.current = { mode: 'new', start: point };
            updateSelection({ x: point.x, y: point.y, width: 0, height: 0 });
          }
        },
        onPanResponderMove: (event) => {
          const gesture = gestureRef.current;
          if (!gesture) {
            return;
          }
          const point = pointFromEvent(event.nativeEvent.pageX, event.nativeEvent.pageY);
          const bounds = viewportRef.current;
          if (gesture.mode === 'new') {
            updateSelection(rectFromPoints(gesture.start, clampPoint(point, bounds)));
          } else if (gesture.mode === 'move') {
            updateSelection(moveRect(gesture.rect, point, gesture.start, bounds));
          } else {
            updateSelection(resizeRect(gesture.rect, gesture.corner, point, bounds));
          }
        },
        onPanResponderRelease: () => {
          const gesture = gestureRef.current;
          gestureRef.current = null;
          if (!gesture) {
            return;
          }
          const current = selectionRef.current;
          if (!current || current.width < MIN_SELECTION_SIZE || current.height < MIN_SELECTION_SIZE) {
            updateSelection(null);
            setError('框选区域太小，请重新拖动。');
            return;
          }
          if (gesture.mode === 'new') {
            void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            if (!confirmRef.current) {
              scheduleAutoSend(current);
            }
          }
        },
        onPanResponderTerminate: () => {
          gestureRef.current = null;
        },
      }),
    [],
  );

  function updateSelection(next: Rect | null) {
    selectionRef.current = next;
    setSelectionState(next);
  }

  function clearAutoSendTimer() {
    if (autoSendTimer.current) {
      clearTimeout(autoSendTimer.current);
      autoSendTimer.current = null;
    }
  }

  function scheduleAutoSend(rect: Rect) {
    setAutoSendPending(true);
    clearAutoSendTimer();
    autoSendTimer.current = setTimeout(() => {
      autoSendTimer.current = null;
      void cropAndSend(rect);
    }, 220);
  }

  function resetSelection() {
    clearAutoSendTimer();
    gestureRef.current = null;
    setAutoSendPending(false);
    setCropping(false);
    setError('');
    updateSelection(null);
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }

  async function cropAndSend(rect: Rect) {
    const sourceWidth = photo.width;
    const sourceHeight = photo.height;
    const currentImageRect = imageRectRef.current;
    if (!sourceWidth || !sourceHeight || !currentImageRect.width || !currentImageRect.height) {
      setError('无法读取照片尺寸，请重新拍摄。');
      return;
    }

    setCropping(true);
    setError('');
    try {
      const relativeX = clamp(rect.x - currentImageRect.x, 0, currentImageRect.width);
      const relativeY = clamp(rect.y - currentImageRect.y, 0, currentImageRect.height);
      const crop = {
        originX: Math.round((relativeX / currentImageRect.width) * sourceWidth),
        originY: Math.round((relativeY / currentImageRect.height) * sourceHeight),
        width: Math.round(
          (Math.min(rect.width, currentImageRect.width - relativeX) / currentImageRect.width) *
            sourceWidth,
        ),
        height: Math.round(
          (Math.min(rect.height, currentImageRect.height - relativeY) / currentImageRect.height) *
            sourceHeight,
        ),
      };
      crop.originX = clamp(crop.originX, 0, sourceWidth - 1);
      crop.originY = clamp(crop.originY, 0, sourceHeight - 1);
      crop.width = clamp(crop.width, 1, sourceWidth - crop.originX);
      crop.height = clamp(crop.height, 1, sourceHeight - crop.originY);

      const result = await manipulateAsync(photo.uri, [{ crop }], {
        compress: 0.92,
        format: SaveFormat.JPEG,
      });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      await onConfirm({
        ...photo,
        uri: result.uri,
        width: result.width,
        height: result.height,
        mimeType: 'image/jpeg',
        fileName: `question-${Date.now()}.jpg`,
      });
    } catch (reason) {
      setAutoSendPending(false);
      setCropping(false);
      setError(reason instanceof Error ? reason.message : '题目图片处理失败，请重试。');
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  }

  const validSelection =
    Boolean(selection) &&
    selection!.width >= MIN_SELECTION_SIZE &&
    selection!.height >= MIN_SELECTION_SIZE;
  const canConfirm = validSelection && !busy && !autoSendPending;

  return (
    <View
      style={styles.root}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        setViewport({ width, height });
      }}
    >
      <Image source={{ uri: photo.uri }} resizeMode="cover" style={styles.fullscreenImage} />

      <View pointerEvents="none" style={styles.overlay}>
        {!selection || selection.width < 2 || selection.height < 2 ? (
          <View style={styles.initialShade}>
            <View
              style={[
                styles.guideFrame,
                {
                  top: insets.top + 66,
                  right: 16,
                  bottom: insets.bottom + 138,
                  left: 16,
                },
              ]}
            >
              <View style={[styles.guideCorner, styles.guideTopLeft]} />
              <View style={[styles.guideCorner, styles.guideTopRight]} />
              <View style={[styles.guideCorner, styles.guideBottomLeft]} />
              <View style={[styles.guideCorner, styles.guideBottomRight]} />
            </View>
            <View style={styles.guideLabel}>
              <Ionicons name="scan-outline" size={18} color={colors.lime} />
              <Text style={styles.guideText}>在题目区域直接拖动</Text>
            </View>
          </View>
        ) : (
          <>
            <SelectionShade viewport={viewport} selection={selection} />
            <View
              style={[
                styles.selectionFrame,
                {
                  left: selection.x,
                  top: selection.y,
                  width: selection.width,
                  height: selection.height,
                },
              ]}
            >
              <View style={[styles.gridLineVertical, { left: '33.333%' }]} />
              <View style={[styles.gridLineVertical, { left: '66.666%' }]} />
              <View style={[styles.gridLineHorizontal, { top: '33.333%' }]} />
              <View style={[styles.gridLineHorizontal, { top: '66.666%' }]} />
              <View style={[styles.selectionHandle, styles.handleTopLeft]} />
              <View style={[styles.selectionHandle, styles.handleTopRight]} />
              <View style={[styles.selectionHandle, styles.handleBottomLeft]} />
              <View style={[styles.selectionHandle, styles.handleBottomRight]} />
            </View>
          </>
        )}
      </View>

      <View style={styles.canvas} {...panResponder.panHandlers} />

      <View style={[styles.header, { paddingTop: insets.top + 10 }]} pointerEvents="box-none">
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回相机"
          disabled={busy}
          hitSlop={10}
          onPress={onCancel}
          style={[styles.headerButton, busy && styles.disabled]}
        >
          <Ionicons name="close" size={22} color={colors.white} />
        </Pressable>
        <View style={styles.titlePill} pointerEvents="none">
          <Text style={styles.headerTitle}>框选题目</Text>
          <Text style={styles.headerSubtitle}>
            {autoSendPending ? '松手完成，正在发送' : '全屏照片 · 拖动框选'}
          </Text>
        </View>
        <View style={styles.headerSpacer} />
      </View>

      <View
        style={[
          styles.footer,
          {
            paddingBottom: Math.max(insets.bottom, 14),
          },
        ]}
      >
        {error ? (
          <View style={styles.errorBar}>
            <Ionicons name="alert-circle-outline" size={17} color="#FFB4A5" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : (
          <Text style={styles.footerHint}>
            {confirmBeforeSend
              ? validSelection
                ? '可拖动选框或四角继续调整'
                : '拖动框选题目区域'
              : '松手后自动裁剪发送'}
          </Text>
        )}

        <View style={styles.footerActions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="重新框选"
            disabled={busy}
            hitSlop={6}
            onPress={resetSelection}
            style={({ pressed }) => [
              styles.secondaryButton,
              pressed && styles.pressed,
              busy && styles.disabled,
            ]}
          >
            <Ionicons name="refresh-outline" size={18} color={colors.white} />
            <Text style={styles.secondaryButtonText}>重新框选</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={!canConfirm}
            hitSlop={6}
            onPress={() => {
              if (selection) {
                void cropAndSend(selection);
              }
            }}
            style={({ pressed }) => [
              styles.confirmButton,
              pressed && styles.pressed,
              !canConfirm && styles.disabled,
            ]}
          >
            <Ionicons name="paper-plane" size={18} color={colors.ink} />
            <Text style={styles.confirmButtonText}>发送题目</Text>
          </Pressable>
        </View>
      </View>

      {busy ? (
        <View style={styles.busyOverlay}>
          <ActivityIndicator color={colors.lime} size="large" />
          <Text style={styles.busyText}>正在裁剪并发送</Text>
        </View>
      ) : null}
    </View>
  );
}

function SelectionShade({ viewport, selection }: { viewport: { width: number; height: number }; selection: Rect }) {
  return (
    <>
      <View style={[styles.shade, { left: 0, top: 0, width: viewport.width, height: selection.y }]} />
      <View
        style={[
          styles.shade,
          {
            left: 0,
            top: selection.y + selection.height,
            width: viewport.width,
            height: Math.max(0, viewport.height - selection.y - selection.height),
          },
        ]}
      />
      <View
        style={[
          styles.shade,
          {
            left: 0,
            top: selection.y,
            width: selection.x,
            height: selection.height,
          },
        ]}
      />
      <View
        style={[
          styles.shade,
          {
            left: selection.x + selection.width,
            top: selection.y,
            width: Math.max(0, viewport.width - selection.x - selection.width),
            height: selection.height,
          },
        ]}
      />
    </>
  );
}

function pointFromEvent(pageX: number, pageY: number): Point {
  return { x: Math.max(0, pageX), y: Math.max(0, pageY) };
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

function clampPoint(point: Point, bounds: { width: number; height: number }): Point {
  return {
    x: clamp(point.x, 0, bounds.width),
    y: clamp(point.y, 0, bounds.height),
  };
}

function isPointInsideRect(x: number, y: number, rect: Rect) {
  return x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height;
}

function rectFromPoints(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  };
}

function moveRect(
  rect: Rect,
  point: Point,
  start: Point,
  bounds: { width: number; height: number },
): Rect {
  const dx = point.x - start.x;
  const dy = point.y - start.y;
  return {
    ...rect,
    x: clamp(rect.x + dx, 0, bounds.width - rect.width),
    y: clamp(rect.y + dy, 0, bounds.height - rect.height),
  };
}

function resizeRect(
  rect: Rect,
  corner: Corner,
  point: Point,
  bounds: { width: number; height: number },
): Rect {
  const clamped = clampPoint(point, bounds);
  let left = rect.x;
  let top = rect.y;
  let right = rect.x + rect.width;
  let bottom = rect.y + rect.height;

  if (corner.includes('left')) {
    left = clamp(clamped.x, 0, right - MIN_SELECTION_SIZE);
  } else {
    right = clamp(clamped.x, left + MIN_SELECTION_SIZE, bounds.width);
  }
  if (corner.includes('top')) {
    top = clamp(clamped.y, 0, bottom - MIN_SELECTION_SIZE);
  } else {
    bottom = clamp(clamped.y, top + MIN_SELECTION_SIZE, bounds.height);
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

function findNearbyCorner(point: Point, rect: Rect): Corner | null {
  const corners: Array<[Corner, Point]> = [
    ['top-left', { x: rect.x, y: rect.y }],
    ['top-right', { x: rect.x + rect.width, y: rect.y }],
    ['bottom-left', { x: rect.x, y: rect.y + rect.height }],
    ['bottom-right', { x: rect.x + rect.width, y: rect.y + rect.height }],
  ];
  return (
    corners.find(([, corner]) => {
      return Math.abs(point.x - corner.x) <= HANDLE_HIT_SIZE &&
        Math.abs(point.y - corner.y) <= HANDLE_HIT_SIZE;
    })?.[0] || null
  );
}

function coverImageRect(
  viewport: { width: number; height: number },
  imageWidth?: number,
  imageHeight?: number,
): Rect {
  if (!viewport.width || !viewport.height || !imageWidth || !imageHeight) {
    return { x: 0, y: 0, width: 0, height: 0 };
  }
  const scale = Math.max(viewport.width / imageWidth, viewport.height / imageHeight);
  const width = imageWidth * scale;
  const height = imageHeight * scale;
  return {
    x: (viewport.width - width) / 2,
    y: (viewport.height - height) / 2,
    width,
    height,
  };
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    overflow: 'hidden',
    backgroundColor: '#050806',
  },
  fullscreenImage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  overlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  canvas: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  initialShade: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.56)',
  },
  guideFrame: {
    position: 'absolute',
  },
  guideCorner: {
    position: 'absolute',
    width: 38,
    height: 38,
    borderColor: colors.lime,
  },
  guideTopLeft: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 7,
  },
  guideTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 7,
  },
  guideBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 7,
  },
  guideBottomRight: {
    right: 0,
    bottom: 0,
    borderRightWidth: 3,
    borderBottomWidth: 3,
    borderBottomRightRadius: 7,
  },
  guideLabel: {
    position: 'absolute',
    alignSelf: 'center',
    top: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 9,
    paddingHorizontal: 13,
    borderRadius: radii.medium,
    backgroundColor: 'rgba(8,13,11,0.86)',
  },
  guideText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  shade: {
    position: 'absolute',
    backgroundColor: 'rgba(0,0,0,0.64)',
  },
  selectionFrame: {
    position: 'absolute',
    borderWidth: 2,
    borderColor: colors.lime,
  },
  gridLineVertical: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(216,237,120,0.28)',
  },
  gridLineHorizontal: {
    position: 'absolute',
    right: 0,
    left: 0,
    height: 1,
    backgroundColor: 'rgba(216,237,120,0.28)',
  },
  selectionHandle: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderWidth: 3,
    borderColor: colors.lime,
    borderRadius: 11,
    backgroundColor: colors.ink,
  },
  handleTopLeft: {
    top: -12,
    left: -12,
  },
  handleTopRight: {
    top: -12,
    right: -12,
  },
  handleBottomLeft: {
    bottom: -12,
    left: -12,
  },
  handleBottomRight: {
    right: -12,
    bottom: -12,
  },
  header: {
    position: 'absolute',
    top: 0,
    right: 0,
    left: 0,
    zIndex: 20,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  headerButton: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.20)',
    borderRadius: 21,
    backgroundColor: 'rgba(8,13,11,0.78)',
  },
  headerSpacer: {
    width: 42,
  },
  titlePill: {
    flex: 1,
    alignItems: 'center',
  },
  headerTitle: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '800',
  },
  headerSubtitle: {
    marginTop: 2,
    color: '#B7C4BE',
    fontSize: 10,
    fontWeight: '600',
  },
  footer: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 30,
    paddingTop: 14,
    paddingHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.12)',
    backgroundColor: 'rgba(6,10,8,0.90)',
  },
  footerHint: {
    minHeight: 20,
    color: '#B7C4BE',
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
  },
  footerActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  secondaryButton: {
    minHeight: 52,
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderWidth: 1,
    borderColor: '#41534A',
    borderRadius: radii.medium,
    backgroundColor: 'rgba(26,37,33,0.96)',
  },
  secondaryButtonText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
  confirmButton: {
    minHeight: 52,
    flex: 1.35,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: radii.medium,
    backgroundColor: colors.lime,
  },
  confirmButtonText: {
    color: colors.ink,
    fontSize: 13,
    fontWeight: '800',
  },
  pressed: {
    opacity: 0.8,
  },
  errorBar: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  errorText: {
    color: '#FFB4A5',
    fontSize: 11,
    fontWeight: '600',
  },
  disabled: {
    opacity: 0.42,
  },
  busyOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: 'rgba(5,8,6,0.76)',
  },
  busyText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
});
