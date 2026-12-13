import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import type { Connection, PairingPayload, PendingPhoto, UploadResult } from './types';

type PairResponse = {
  ok: boolean;
  token: string;
  deviceId: string;
  desktopName: string;
};

export function parsePairingPayload(rawValue: string): PairingPayload {
  const raw = rawValue.trim();
  let query = '';

  if (raw.startsWith('photobridge://pair?')) {
    query = raw.slice(raw.indexOf('?') + 1);
  } else {
    try {
      const parsed = new URL(raw);
      if (parsed.pathname === '/pair') {
        query = parsed.search.slice(1);
      }
    } catch {
      // Fall through to the manual address parser.
    }
  }

  if (query) {
    const params = query.split('&').reduce<Record<string, string>>((result, pair) => {
      const separator = pair.indexOf('=');
      if (separator > 0) {
        const key = decodeURIComponent(pair.slice(0, separator));
        const value = decodeURIComponent(pair.slice(separator + 1));
        result[key] = value;
      }
      return result;
    }, {});

    if (params.url && params.code) {
      return {
        baseUrl: normalizeBaseUrl(params.url),
        pairCode: params.code.trim().toUpperCase(),
        desktopName: params.name,
      };
    }
  }

  throw new Error('这不是 PhotoBridge 的配对二维码，请回到电脑端刷新后重试。');
}

export function normalizeBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('请输入电脑地址。');
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  try {
    const parsed = new URL(withProtocol);
    if (!parsed.hostname || !parsed.port) {
      throw new Error();
    }
    return `http://${parsed.hostname}:${parsed.port}`;
  } catch {
    throw new Error('地址格式应为 192.168.1.10:47821。');
  }
}

export async function pairWithComputer(
  payload: PairingPayload,
  deviceName: string,
): Promise<Connection> {
  const response = await requestJson<PairResponse>(`${payload.baseUrl}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pairCode: payload.pairCode,
      deviceName,
      platform: Platform.OS,
    }),
    timeoutMs: 12000,
  });

  if (!response.ok || !response.token || !response.deviceId) {
    throw new Error('配对没有完成，请刷新电脑端二维码后重试。');
  }

  return {
    baseUrl: payload.baseUrl,
    token: response.token,
    deviceId: response.deviceId,
    desktopName: response.desktopName || payload.desktopName || '电脑',
  };
}

export async function checkConnection(connection: Connection): Promise<boolean> {
  try {
    const response = await fetchWithTimeout(`${connection.baseUrl}/api/health`, {}, 4500);
    return response.ok;
  } catch {
    return false;
  }
}

export async function uploadPhoto(
  connection: Connection,
  photo: PendingPhoto,
): Promise<UploadResult> {
  const form = new FormData();
  const fallbackName = `photo-${Date.now()}.jpg`;
  const file = new File(photo.uri);
  if (!file.exists) {
    throw new Error('照片临时文件已失效，请重新拍摄。');
  }
  form.append('photo', file, photo.fileName || fallbackName);
  form.append('capturedAt', photo.capturedAt);
  if (photo.width) {
    form.append('width', String(photo.width));
  }
  if (photo.height) {
    form.append('height', String(photo.height));
  }

  const response = await fetchWithTimeout(
    `${connection.baseUrl}/api/photos`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${connection.token}`,
      },
      body: form,
    },
    60000,
  );

  const data = (await response.json()) as UploadResult & { error?: string };
  if (!response.ok || !data.ok) {
    throw new Error(data.error || '电脑端没有接收这张照片。');
  }
  return data;
}

async function requestJson<T>(
  url: string,
  options: RequestInit & { timeoutMs: number },
): Promise<T> {
  const { timeoutMs, ...fetchOptions } = options;
  const response = await fetchWithTimeout(url, fetchOptions, timeoutMs);
  const data = (await response.json()) as T & { error?: string };
  if (!response.ok) {
    throw new Error(data.error || '无法连接电脑端。');
  }
  return data;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error('连接电脑超时，请确认两端在同一 Wi-Fi。');
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
