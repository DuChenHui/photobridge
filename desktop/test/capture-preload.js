const { contextBridge } = require('electron');

const qrArgument = process.argv.find((argument) => argument.startsWith('--test-qr='));
const previewArgument = process.argv.find((argument) => argument.startsWith('--test-preview='));
const qrDataUrl = qrArgument
  ? Buffer.from(qrArgument.slice('--test-qr='.length), 'base64').toString()
  : '';
const preview = previewArgument
  ? Buffer.from(previewArgument.slice('--test-preview='.length), 'base64').toString()
  : '';

const state = {
  appName: 'PhotoBridge',
  version: '1.0.2',
  computerName: 'DEMO-PC',
  server: { running: true, port: 47821, host: '0.0.0.0', error: null },
  networks: [
    { name: 'WLAN', address: '192.0.2.28', label: '无线网络', score: 125 },
    { name: 'Ethernet', address: '10.0.2.15', label: '以太网', score: 15 },
  ],
  selectedAddress: '192.0.2.28',
  baseUrl: 'http://192.0.2.28:47821',
  pairCode: 'AB12-CD34',
  qrDataUrl,
  saveRoot: 'C:\\Users\\Public\\Pictures\\PhotoBridge',
  minimizeToTray: true,
  autoPaste: true,
  pairedDevices: [
    {
      id: 'device-1',
      name: 'Pixel 9',
      platform: 'android',
      pairedAt: '2026-12-13T09:12:00.000Z',
      lastSeenAt: '2026-12-13T10:25:00.000Z',
    },
    {
      id: 'device-2',
      name: 'iPhone',
      platform: 'ios',
      pairedAt: '2026-12-12T04:10:00.000Z',
      lastSeenAt: '2026-12-13T02:25:00.000Z',
    },
  ],
  recentTransfers: [
    {
      id: 'photo-1',
      fileName: '10-25-18-240.jpg',
      fullPath: 'C:\\Users\\Public\\Pictures\\PhotoBridge\\2026\\12\\13\\10-25-18-240.jpg',
      relativePath: '2026/12/13/10-25-18-240.jpg',
      receivedAt: '2026-12-13T10:25:18.000Z',
      deviceName: 'Pixel 9',
      width: 4032,
      height: 3024,
      clipboard: true,
      autoPaste: {
        status: 'pasted',
        message: '已自动粘贴到前台应用。',
      },
      preview,
    },
  ],
};

contextBridge.exposeInMainWorld('photoBridge', {
  getState: async () => state,
  chooseFolder: async () => state,
  openFolder: async () => ({ ok: true }),
  showPhoto: async () => ({ ok: true }),
  selectNetwork: async () => state,
  rotatePairCode: async () => state,
  removeDevice: async () => state,
  setMinimizeToTray: async () => state,
  onStateChanged: () => () => {},
});
