const elements = {
  serverStatus: document.querySelector('#serverStatus'),
  serverStatusText: document.querySelector('#serverStatusText'),
  qrShell: document.querySelector('#qrShell'),
  qrCode: document.querySelector('#qrCode'),
  pairCode: document.querySelector('#pairCode'),
  pairPrompt: document.querySelector('#pairPrompt'),
  endpoint: document.querySelector('#endpoint'),
  networkSelect: document.querySelector('#networkSelect'),
  receiptsPanel: document.querySelector('.receipts-panel'),
  recentEmpty: document.querySelector('#recentEmpty'),
  recentList: document.querySelector('#recentList'),
  receiptCount: document.querySelector('#receiptCount'),
  clipboardState: document.querySelector('#clipboardState'),
  archiveState: document.querySelector('#archiveState'),
  autoPasteState: document.querySelector('#autoPasteState'),
  lastPreview: document.querySelector('#lastPreview'),
  lastPreviewImage: document.querySelector('#lastPreviewImage'),
  lastPhotoName: document.querySelector('#lastPhotoName'),
  lastPhotoTime: document.querySelector('#lastPhotoTime'),
  saveRoot: document.querySelector('#saveRoot'),
  deviceSummary: document.querySelector('#deviceSummary'),
  deviceList: document.querySelector('#deviceList'),
  trayToggle: document.querySelector('#trayToggle'),
  autoPasteToggle: document.querySelector('#autoPasteToggle'),
  versionLabel: document.querySelector('#versionLabel'),
  toast: document.querySelector('#toast'),
  toastText: document.querySelector('#toastText'),
};

let currentState = null;
let toastTimer = null;
let renderGeneration = 0;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  refreshIcons();
  bindEvents();
  window.photoBridge.onStateChanged(() => loadState());
  await loadState();
}

function bindEvents() {
  document.querySelector('#openFolderTop').addEventListener('click', openFolder);
  document.querySelector('#openFolderInline').addEventListener('click', openFolder);
  document.querySelector('#openFolderSide').addEventListener('click', openFolder);
  document.querySelector('#savePath').addEventListener('click', openFolder);
  document.querySelector('#changeFolder').addEventListener('click', changeFolder);
  document.querySelector('#rotatePairCode').addEventListener('click', rotatePairCode);
  document.querySelector('#networkSelect').addEventListener('change', (event) => {
    selectNetwork(event.target.value);
  });
  elements.trayToggle.addEventListener('change', async () => {
    try {
      await window.photoBridge.setMinimizeToTray(elements.trayToggle.checked);
    } catch (error) {
      showToast(readError(error), true);
    }
  });
  elements.autoPasteToggle.addEventListener('change', async () => {
    try {
      await window.photoBridge.setAutoPaste(elements.autoPasteToggle.checked);
      showToast(
        elements.autoPasteToggle.checked ? '已启用接收后自动粘贴' : '已关闭自动粘贴',
      );
    } catch (error) {
      showToast(readError(error), true);
    }
  });
}

async function loadState() {
  try {
    const state = await window.photoBridge.getState();
    currentState = state;
    render(state);
  } catch (error) {
    showToast(readError(error), true);
  }
}

function render(state) {
  const generation = ++renderGeneration;
  const online = Boolean(state.server?.running && state.baseUrl);
  elements.serverStatus.classList.toggle('online', online);
  elements.serverStatus.classList.toggle('offline', !online);
  elements.serverStatusText.textContent = online
    ? `接收服务在线 · ${state.server.port}`
    : state.server?.error
      ? '接收服务启动失败'
      : '未找到可用局域网';

  elements.qrShell.classList.toggle('unavailable', !state.qrDataUrl);
  if (state.qrDataUrl && elements.qrCode.src !== state.qrDataUrl) {
    elements.qrCode.src = state.qrDataUrl;
  }
  elements.pairCode.textContent = state.pairCode || '----';
  elements.endpoint.textContent = state.baseUrl || '等待网络';
  elements.pairPrompt.textContent = online
    ? '配对成功后即可直接拍照发送。'
    : '连接一个可用的局域网后会显示二维码。';

  renderNetworks(state);
  renderRecentTransfers(state);
  renderDevices(state);
  renderPreview(state);
  renderSaveRoot(state);

  elements.trayToggle.checked = Boolean(state.minimizeToTray);
  elements.autoPasteToggle.checked = Boolean(state.autoPaste);
  elements.versionLabel.textContent = `PhotoBridge ${state.version || ''} · ${state.computerName || ''}`;

  if (generation === renderGeneration) {
    refreshIcons();
  }
}

function renderNetworks(state) {
  const networks = Array.isArray(state.networks) ? state.networks : [];
  elements.networkSelect.replaceChildren();
  if (!networks.length) {
    const option = document.createElement('option');
    option.textContent = '未检测到局域网地址';
    option.value = '';
    elements.networkSelect.append(option);
    elements.networkSelect.disabled = true;
    return;
  }
  elements.networkSelect.disabled = false;
  for (const network of networks) {
    const option = document.createElement('option');
    option.value = network.address;
    option.textContent = `${network.label} · ${network.address}`;
    option.selected = network.address === state.selectedAddress;
    elements.networkSelect.append(option);
  }
}

function renderRecentTransfers(state) {
  const transfers = Array.isArray(state.recentTransfers) ? state.recentTransfers : [];
  elements.receiptCount.textContent = `${transfers.length} 张`;
  elements.recentEmpty.classList.toggle('hidden', transfers.length > 0);
  elements.recentList.replaceChildren();

  for (const transfer of transfers) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'recent-item';
    button.title = transfer.relativePath;

    const image = document.createElement('img');
    image.src = transfer.preview || '';
    image.alt = transfer.fileName;

    const copy = document.createElement('div');
    copy.className = 'recent-copy';
    const name = document.createElement('strong');
    name.textContent = transfer.fileName;
    const meta = document.createElement('span');
    meta.textContent = `${transfer.deviceName} · ${formatDate(transfer.receivedAt)}`;
    copy.append(name, meta);

    const icon = document.createElement('i');
    icon.dataset.lucide = 'folder-search';
    icon.setAttribute('aria-hidden', 'true');
    button.append(image, copy, icon);
    button.addEventListener('click', async () => {
      const result = await window.photoBridge.showPhoto(transfer.fullPath);
      if (!result.ok) {
        showToast(result.error || '无法定位这张照片。', true);
      }
    });
    elements.recentList.append(button);
  }
}

function renderDevices(state) {
  const devices = Array.isArray(state.pairedDevices) ? state.pairedDevices : [];
  elements.deviceSummary.textContent = devices.length ? `${devices.length} 台设备` : '暂无设备';
  elements.deviceList.replaceChildren();
  if (!devices.length) {
    const empty = document.createElement('div');
    empty.className = 'device-empty';
    empty.textContent = '扫描二维码后，手机型号会显示在这里。';
    elements.deviceList.append(empty);
    return;
  }

  for (const device of devices) {
    const row = document.createElement('div');
    row.className = 'device-item';

    const iconShell = document.createElement('span');
    iconShell.className = 'device-icon';
    const icon = document.createElement('i');
    icon.dataset.lucide = device.platform === 'ios' ? 'smartphone' : 'tablet-smartphone';
    icon.setAttribute('aria-hidden', 'true');
    iconShell.append(icon);

    const copy = document.createElement('div');
    copy.className = 'device-copy';
    const name = document.createElement('strong');
    name.textContent = device.name || '手机';
    const meta = document.createElement('span');
    meta.textContent = `最近连接 ${formatDate(device.lastSeenAt || device.pairedAt)}`;
    copy.append(name, meta);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove-device';
    remove.title = '撤销此设备';
    remove.setAttribute('aria-label', '撤销此设备');
    const removeIcon = document.createElement('i');
    removeIcon.dataset.lucide = 'x';
    removeIcon.setAttribute('aria-hidden', 'true');
    remove.append(removeIcon);
    remove.addEventListener('click', async () => {
      const commands = window.photoBridge;
      if (!window.confirm(`撤销“${device.name}”的配对？该手机需要重新扫码。`)) {
        return;
      }
      try {
        await commands.removeDevice(device.id);
        showToast('已撤销这台设备的配对');
      } catch (error) {
        showToast(readError(error), true);
      }
    });
    row.append(iconShell, copy, remove);
    elements.deviceList.append(row);
  }
}

function renderPreview(state) {
  const last = state.recentTransfers?.[0];
  elements.lastPreview.classList.toggle('is-empty', !last);
  if (!last) {
    elements.lastPreviewImage.removeAttribute('src');
    elements.lastPhotoName.textContent = '暂无照片';
    elements.lastPhotoTime.textContent = '--';
    elements.clipboardState.textContent = '等待照片';
    elements.clipboardState.className = 'mini-status neutral';
    elements.archiveState.textContent = '已启用';
    elements.archiveState.className = 'mini-status ready';
    elements.autoPasteState.textContent = '等待照片';
    elements.autoPasteState.className = 'mini-status neutral';
    elements.autoPasteState.title = '';
    return;
  }

  elements.lastPreviewImage.src = last.preview || '';
  elements.lastPreviewImage.alt = last.fileName;
  elements.lastPhotoName.textContent = last.relativePath;
  elements.lastPhotoTime.textContent = `${formatDate(last.receivedAt)} · ${last.width || '?'}×${
    last.height || '?'
  }`;
  elements.clipboardState.textContent = last.clipboard ? '已复制' : '复制失败';
  elements.clipboardState.className = `mini-status ${last.clipboard ? 'ready' : 'active'}`;
  elements.archiveState.textContent = '已保存';
  elements.archiveState.className = 'mini-status ready';
  const autoPaste = last.autoPaste || { status: 'waiting', message: '等待处理。' };
  elements.autoPasteState.textContent =
    autoPaste.status === 'pasted'
      ? '已粘贴'
      : autoPaste.status === 'failed'
        ? '粘贴失败'
        : autoPaste.status === 'disabled'
          ? '未启用'
          : '未粘贴';
  elements.autoPasteState.className = `mini-status ${
    autoPaste.status === 'pasted'
      ? 'ready'
      : autoPaste.status === 'failed'
        ? 'active'
        : 'neutral'
  }`;
  elements.autoPasteState.title = autoPaste.message || '';
}

function renderSaveRoot(state) {
  elements.saveRoot.textContent = state.saveRoot || '未设置';
  elements.saveRoot.title = state.saveRoot || '';
}

async function openFolder() {
  const result = await window.photoBridge.openFolder();
  if (!result.ok) {
    showToast(result.error || '无法打开照片目录。', true);
  }
}

async function changeFolder() {
  try {
    await window.photoBridge.chooseFolder();
    showToast('保存位置已更新');
  } catch (error) {
    showToast(readError(error), true);
  }
}

async function rotatePairCode() {
  try {
    await window.photoBridge.rotatePairCode();
    showToast('配对二维码已刷新，已配对设备不受影响');
  } catch (error) {
    showToast(readError(error), true);
  }
}

async function selectNetwork(address) {
  try {
    await window.photoBridge.selectNetwork(address);
    showToast('手机连接地址已切换');
  } catch (error) {
    showToast(readError(error), true);
  }
}

function refreshIcons() {
  if (window.lucide) {
    window.lucide.createIcons({
      attrs: {
        'stroke-width': 2,
      },
    });
  }
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '--';
  }
  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date);
}

function showToast(text, isError = false) {
  elements.toastText.textContent = text;
  elements.toast.classList.toggle('error', isError);
  elements.toast.classList.add('visible');
  if (toastTimer) {
    clearTimeout(toastTimer);
  }
  toastTimer = setTimeout(() => elements.toast.classList.remove('visible'), 2800);
}

function readError(error) {
  if (typeof error === 'string') {
    return error;
  }
  return error?.message || '操作没有完成，请重试。';
}
