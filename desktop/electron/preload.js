const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('photoBridge', {
  getState: () => ipcRenderer.invoke('app:get-state'),
  chooseFolder: () => ipcRenderer.invoke('app:choose-folder'),
  openFolder: () => ipcRenderer.invoke('app:open-folder'),
  showPhoto: (photoPath) => ipcRenderer.invoke('app:show-photo', photoPath),
  selectNetwork: (address) => ipcRenderer.invoke('app:select-network', address),
  rotatePairCode: () => ipcRenderer.invoke('app:rotate-pair-code'),
  removeDevice: (deviceId) => ipcRenderer.invoke('app:remove-device', deviceId),
  setMinimizeToTray: (enabled) => ipcRenderer.invoke('app:set-minimize-to-tray', enabled),
  setAutoPaste: (enabled) => ipcRenderer.invoke('app:set-auto-paste', enabled),
  onStateChanged: (callback) => {
    const listener = () => callback();
    ipcRenderer.on('app:state-changed', listener);
    return () => ipcRenderer.removeListener('app:state-changed', listener);
  },
});
