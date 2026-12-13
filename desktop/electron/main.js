const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  app,
  BrowserWindow,
  clipboard,
  ClipboardItem,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  shell,
  Tray,
} = require('electron');
const QRCode = require('qrcode');

const { createPairCode, createPhotoServer } = require('./server');

const APP_NAME = 'PhotoBridge';
const SERVER_PORT = 47821;
const MAX_RECENT_TRANSFERS = 12;
const TRAY_ICON_DATA_URL =
  'data:image/svg+xml;base64,' +
  Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">' +
      '<rect width="32" height="32" rx="7" fill="#F45B3F"/>' +
      '<circle cx="16" cy="16" r="8" fill="none" stroke="white" stroke-width="5"/>' +
      '</svg>',
  ).toString('base64');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let config = null;
let configPath = '';
let serverInfo = null;
let httpServer = null;
let recentTransfers = [];

app.setName(APP_NAME);
app.setAppUserModelId('com.photobridge.desktop');

const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) {
  app.quit();
} else {
  app.on('second-instance', () => showMainWindow());
  app.whenReady().then(startApplication).catch(handleFatalStartupError);
}

async function startApplication() {
  configPath = path.join(app.getPath('userData'), 'config.json');
  config = loadConfig();
  ensureSaveRoot();

  try {
    httpServer = await startReceiveServer();
  } catch (error) {
    console.error('[main] server failed', error);
  }

  createMainWindow();
  createTray();
  registerIpcHandlers();

  app.on('activate', () => {
    if (mainWindow) {
      showMainWindow();
    } else {
      createMainWindow();
    }
  });
}

async function startReceiveServer() {
  const photoServer = createPhotoServer({
    computerName: os.hostname(),
    pairCode: config.pairCode,
    validatePairCode: (submittedCode) => safeEqual(submittedCode, config.pairCode),
    authenticate: authenticateDevice,
    pairDevice: registerDevice,
    receivePhoto: receivePhoto,
  });
  const result = await photoServer.start(SERVER_PORT);
  httpServer = result.server;
  serverInfo = {
    running: true,
    port: result.port,
    host: result.host,
    error: null,
  };
  console.log(`[main] listening on ${result.host}:${result.port}`);
  return result.server;
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1260,
    height: 760,
    minWidth: 1180,
    minHeight: 650,
    show: false,
    backgroundColor: '#EEF1EF',
    title: APP_NAME,
    icon: path.join(__dirname, '..', 'assets', 'icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('close', (event) => {
    if (!isQuitting && config.minimizeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });
}

function createTray() {
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL).resize({ width: 16, height: 16 });
  tray = new Tray(icon);
  tray.setToolTip(APP_NAME);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '打开 PhotoBridge', click: showMainWindow },
      {
        label: '打开照片文件夹',
        click: () => {
          shell.openPath(config.saveRoot);
        },
      },
      { type: 'separator' },
      {
        label: '退出',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]),
  );
  tray.on('click', showMainWindow);
}

function showMainWindow() {
  if (!mainWindow) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }
  mainWindow.show();
  mainWindow.focus();
}

function registerIpcHandlers() {
  ipcMain.handle('app:get-state', () => getPublicState());
  ipcMain.handle('app:choose-folder', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '选择照片保存位置',
      defaultPath: config.saveRoot,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (!result.canceled && result.filePaths[0]) {
      config.saveRoot = result.filePaths[0];
      ensureSaveRoot();
      saveConfig();
      broadcastState();
    }
    return getPublicState();
  });
  ipcMain.handle('app:open-folder', async () => {
    ensureSaveRoot();
    const error = await shell.openPath(config.saveRoot);
    return { ok: !error, error: error || null };
  });
  ipcMain.handle('app:show-photo', async (_event, photoPath) => {
    const resolved = path.resolve(String(photoPath || ''));
    if (!isPathInside(resolved, config.saveRoot) || !fs.existsSync(resolved)) {
      return { ok: false, error: '照片不存在，可能已被移动。' };
    }
    shell.showItemInFolder(resolved);
    return { ok: true };
  });
  ipcMain.handle('app:select-network', (_event, address) => {
    const networks = getLanNetworks();
    if (networks.some((network) => network.address === address)) {
      config.selectedAddress = address;
      saveConfig();
      broadcastState();
    }
    return getPublicState();
  });
  ipcMain.handle('app:rotate-pair-code', () => {
    config.pairCode = createPairCode();
    saveConfig();
    broadcastState();
    return getPublicState();
  });
  ipcMain.handle('app:remove-device', (_event, deviceId) => {
    config.pairedDevices = config.pairedDevices.filter((device) => device.id !== deviceId);
    saveConfig();
    broadcastState();
    return getPublicState();
  });
  ipcMain.handle('app:set-minimize-to-tray', (_event, enabled) => {
    config.minimizeToTray = Boolean(enabled);
    saveConfig();
    broadcastState();
    return getPublicState();
  });
  ipcMain.handle('app:set-auto-paste', (_event, enabled) => {
    config.autoPaste = Boolean(enabled);
    saveConfig();
    broadcastState();
    return getPublicState();
  });
}

async function getPublicState() {
  const networks = getLanNetworks();
  if (
    config.selectedAddress &&
    !networks.some((network) => network.address === config.selectedAddress)
  ) {
    config.selectedAddress = null;
  }
  const selectedNetwork =
    networks.find((network) => network.address === config.selectedAddress) || networks[0] || null;
  const baseUrl = selectedNetwork && serverInfo?.running
    ? `http://${selectedNetwork.address}:${serverInfo.port}`
    : null;
  const pairingPayload = baseUrl
    ? `photobridge://pair?url=${encodeURIComponent(baseUrl)}&code=${encodeURIComponent(
        config.pairCode,
      )}&name=${encodeURIComponent(os.hostname())}`
    : '';
  let qrDataUrl = '';
  if (pairingPayload) {
    qrDataUrl = await QRCode.toDataURL(pairingPayload, {
      errorCorrectionLevel: 'M',
      margin: 1,
      width: 320,
      color: {
        dark: '#14241FFF',
        light: '#FFFFFFFF',
      },
    });
  }

  return {
    appName: APP_NAME,
    version: app.getVersion(),
    computerName: os.hostname(),
    server: serverInfo,
    networks,
    selectedAddress: selectedNetwork?.address || null,
    baseUrl,
    pairCode: config.pairCode,
    qrDataUrl,
    saveRoot: config.saveRoot,
    minimizeToTray: config.minimizeToTray,
    autoPaste: config.autoPaste,
    pairedDevices: config.pairedDevices.map(({ token, ...device }) => device),
    recentTransfers,
  };
}

async function registerDevice({ deviceName, platform, remoteAddress }) {
  const device = {
    id: crypto.randomUUID(),
    token: crypto.randomBytes(32).toString('hex'),
    name: deviceName,
    platform,
    remoteAddress,
    pairedAt: new Date().toISOString(),
    lastSeenAt: new Date().toISOString(),
  };
  config.pairedDevices = [
    device,
    ...config.pairedDevices.filter((existing) => existing.name !== device.name),
  ].slice(0, 20);
  saveConfig();
  broadcastState();
  return device;
}

function authenticateDevice(token) {
  const device = config.pairedDevices.find((candidate) =>
    safeEqual(String(token), candidate.token),
  );
  if (!device) {
    return null;
  }
  device.lastSeenAt = new Date().toISOString();
  saveConfig();
  return device;
}

async function receivePhoto({
  buffer,
  mimetype,
  originalName,
  capturedAt,
  width,
  height,
  device,
}) {
  const image = nativeImage.createFromBuffer(buffer);
  if (image.isEmpty()) {
    const error = new Error('文件不是可识别的图片格式。');
    error.statusCode = 415;
    throw error;
  }

  const captureDate = parseCaptureDate(capturedAt);
  const year = String(captureDate.getFullYear());
  const month = String(captureDate.getMonth() + 1).padStart(2, '0');
  const day = String(captureDate.getDate()).padStart(2, '0');
  const outputDirectory = path.join(config.saveRoot, year, month, day);
  fs.mkdirSync(outputDirectory, { recursive: true });

  const normalizedType = normalizeImageType(mimetype, originalName);
  const extension = normalizedType === 'image/png' ? '.png' : '.jpg';
  const outputBuffer =
    normalizedType === 'image/png' || normalizedType === 'image/jpeg'
      ? buffer
      : image.toPNG();
  const outputExtension =
    normalizedType === 'image/png' || normalizedType === 'image/jpeg'
      ? extension
      : '.png';
  const time = [
    String(captureDate.getHours()).padStart(2, '0'),
    String(captureDate.getMinutes()).padStart(2, '0'),
    String(captureDate.getSeconds()).padStart(2, '0'),
  ].join('-');
  const milliseconds = String(captureDate.getMilliseconds()).padStart(3, '0');
  const baseName = `${time}-${milliseconds}`;
  const outputPath = writeUniqueFile(outputDirectory, baseName, outputExtension, outputBuffer);

  let clipboardCopied = false;
  try {
    await writeImageToClipboard(image);
    clipboardCopied = true;
  } catch (error) {
    console.error('[main] clipboard failed', error);
  }
  const autoPaste = clipboardCopied && config.autoPaste
    ? await runAutoPaste()
    : {
        status: config.autoPaste ? 'waiting' : 'disabled',
        message: config.autoPaste ? '剪贴板写入失败，未自动粘贴。' : '自动粘贴已关闭。',
      };

  const size = image.getSize();
  const preview = image
    .resize({
      width: 420,
      height: 280,
      quality: 'good',
    })
    .toDataURL();
  const record = {
    id: crypto.randomUUID(),
    fileName: path.basename(outputPath),
    fullPath: outputPath,
    relativePath: path.relative(config.saveRoot, outputPath).replaceAll('\\', '/'),
    receivedAt: new Date().toISOString(),
    deviceName: device?.name || '手机',
    width: size.width || width || null,
    height: size.height || height || null,
    clipboard: clipboardCopied,
    autoPaste,
    preview,
  };
  recentTransfers = [record, ...recentTransfers].slice(0, MAX_RECENT_TRANSFERS);
  broadcastState();

  return {
    id: record.id,
    fileName: record.fileName,
    folder: `${year}/${month}/${day}`,
    clipboard: clipboardCopied,
    autoPaste,
    receivedAt: record.receivedAt,
  };
}

function runAutoPaste() {
  return new Promise((resolve) => {
    const scriptPath = app.isPackaged
      ? path.join(process.resourcesPath, 'app.asar.unpacked', 'electron', 'auto-paste.ps1')
      : path.join(__dirname, 'auto-paste.ps1');
    const powershellPath = path.join(
      process.env.SystemRoot || 'C:\\Windows',
      'System32',
      'WindowsPowerShell',
      'v1.0',
      'powershell.exe',
    );
    const child = spawn(
      powershellPath,
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        scriptPath,
        '-SelfExe',
        process.execPath,
      ],
      {
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    let finished = false;
    let stderr = '';
    const timer = setTimeout(() => {
      if (!finished) {
        finished = true;
        child.kill();
        resolve({ status: 'failed', message: '自动粘贴超时，请检查前台应用。' });
      }
    }, 3500);

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', (error) => {
      if (!finished) {
        finished = true;
        clearTimeout(timer);
        resolve({ status: 'failed', message: error.message });
      }
    });
    child.on('close', (code) => {
      if (finished) {
        return;
      }
      finished = true;
      clearTimeout(timer);
      if (code === 0) {
        resolve({ status: 'pasted', message: '已自动粘贴到前台应用。' });
      } else if (code === 4) {
        resolve({ status: 'skipped', message: 'PhotoBridge 在前台，未自动粘贴。' });
      } else if (code === 3) {
        resolve({ status: 'skipped', message: '未找到可粘贴的前台窗口。' });
      } else {
        resolve({
          status: 'failed',
          message: stderr.trim().split(/\r?\n/).pop() || `自动粘贴失败（${code}）。`,
        });
      }
    });
  });
}

async function writeImageToClipboard(image) {
  if (
    typeof clipboard.write === 'function' &&
    typeof ClipboardItem === 'function' &&
    typeof clipboard.has === 'function'
  ) {
    const pngBuffer = image.toPNG();
    let lastError = null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const imageBlob = new Blob([pngBuffer], { type: 'image/png' });
        await clipboard.write([
          new ClipboardItem({
            'image/png': imageBlob,
          }),
        ]);
        if (await clipboard.has('image/png')) {
          return;
        }
        lastError = new Error('剪贴板写入后未检测到 PNG 图片。');
      } catch (error) {
        lastError = error;
      }
      await new Promise((resolve) => setTimeout(resolve, 120));
    }

    throw lastError || new Error('无法写入 Windows 图片剪贴板。');
  }

  if (typeof clipboard.writeImage === 'function') {
    clipboard.writeImage(image);
    return;
  }

  throw new Error('当前 Electron 运行时不支持图片剪贴板。');
}

function writeUniqueFile(directory, baseName, extension, buffer) {
  let counter = 0;
  while (counter < 1000) {
    const suffix = counter === 0 ? '' : `-${counter}`;
    const outputPath = path.join(directory, `${baseName}${suffix}${extension}`);
    try {
      fs.writeFileSync(outputPath, buffer, { flag: 'wx' });
      return outputPath;
    } catch (error) {
      if (error.code !== 'EEXIST') {
        throw error;
      }
      counter += 1;
    }
  }
  throw new Error('无法生成不重复的照片文件名。');
}

function normalizeImageType(mimetype, originalName) {
  const lowerName = String(originalName || '').toLowerCase();
  if (mimetype === 'image/png' || lowerName.endsWith('.png')) {
    return 'image/png';
  }
  if (
    mimetype === 'image/jpeg' ||
    mimetype === 'image/jpg' ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg')
  ) {
    return 'image/jpeg';
  }
  return 'converted';
}

function parseCaptureDate(value) {
  const date = new Date(value || Date.now());
  const timestamp = date.getTime();
  if (
    Number.isNaN(timestamp) ||
    date.getFullYear() < 2000 ||
    date.getFullYear() > 2100
  ) {
    return new Date();
  }
  return date;
}

function broadcastState() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('app:state-changed');
  }
}

function getLanNetworks() {
  const interfaces = os.networkInterfaces();
  const networks = [];
  for (const [name, addresses] of Object.entries(interfaces)) {
    for (const address of addresses || []) {
      if (
        address.family !== 'IPv4' ||
        address.internal ||
        !address.address ||
        address.address.startsWith('169.254.')
      ) {
        continue;
      }
      networks.push({
        name,
        address: address.address,
        label: formatNetworkLabel(name),
        score: networkScore(name, address.address),
      });
    }
  }
  return networks.sort((left, right) => right.score - left.score || left.label.localeCompare(right.label));
}

function networkScore(name, address) {
  const lower = name.toLowerCase();
  let score = 0;
  if (/wi-?fi|wlan|wireless|wireless lan|以太网|ethernet/.test(lower)) {
    score += 100;
  }
  if (/vmware|virtualbox|vethernet|wsl|loopback|tailscale|zerotier|vpn/.test(lower)) {
    score -= 200;
  }
  if (address.startsWith('192.168.')) {
    score += 25;
  } else if (address.startsWith('10.')) {
    score += 15;
  }
  return score;
}

function formatNetworkLabel(name) {
  const labels = {
    'Wi-Fi': 'Wi-Fi',
    WLAN: '无线网络',
    Ethernet: '以太网',
  };
  return labels[name] || name;
}

function loadConfig() {
  const defaults = {
    pairCode: createPairCode(),
    saveRoot: path.join(app.getPath('pictures'), APP_NAME),
    minimizeToTray: true,
    autoPaste: true,
    selectedAddress: null,
    pairedDevices: [],
  };
  try {
    if (!fs.existsSync(configPath)) {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(defaults, null, 2));
      return defaults;
    }
    const loaded = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    return {
      ...defaults,
      ...loaded,
      pairedDevices: Array.isArray(loaded.pairedDevices) ? loaded.pairedDevices : [],
      minimizeToTray:
        typeof loaded.minimizeToTray === 'boolean'
          ? loaded.minimizeToTray
          : defaults.minimizeToTray,
      autoPaste:
        typeof loaded.autoPaste === 'boolean'
          ? loaded.autoPaste
          : defaults.autoPaste,
    };
  } catch (error) {
    console.error('[main] config load failed', error);
    return defaults;
  }
}

function saveConfig() {
  const temporaryPath = `${configPath}.tmp`;
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(temporaryPath, JSON.stringify(config, null, 2));
  fs.renameSync(temporaryPath, configPath);
}

function ensureSaveRoot() {
  fs.mkdirSync(config.saveRoot, { recursive: true });
}

function safeEqual(left, right) {
  const leftBuffer = Buffer.from(String(left));
  const rightBuffer = Buffer.from(String(right));
  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function isPathInside(candidate, parent) {
  const relative = path.relative(path.resolve(parent), candidate);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function handleFatalStartupError(error) {
  console.error('[main] startup failed', error);
  dialog.showErrorBox('PhotoBridge 无法启动', error instanceof Error ? error.message : String(error));
  app.quit();
}

app.on('before-quit', () => {
  isQuitting = true;
  if (httpServer) {
    httpServer.close();
  }
});

app.on('window-all-closed', () => {
  if (!config?.minimizeToTray) {
    app.quit();
  }
});
