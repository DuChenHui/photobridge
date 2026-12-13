export type Connection = {
  baseUrl: string;
  token: string;
  deviceId: string;
  desktopName: string;
};

export type PairingPayload = {
  baseUrl: string;
  pairCode: string;
  desktopName?: string;
};

export type UploadResult = {
  ok: boolean;
  id: string;
  fileName: string;
  folder: string;
  clipboard: boolean;
  receivedAt: string;
};

export type PendingPhoto = {
  uri: string;
  capturedAt: string;
  width?: number;
  height?: number;
  mimeType?: string;
  fileName?: string;
};

export type MobilePreferences = {
  questionMode: boolean;
  confirmBeforeSend: boolean;
  silentShutter: boolean;
};
