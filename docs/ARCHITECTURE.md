# Architecture

PhotoBridge consists of two applications connected over the local network.

## Desktop

- Electron main process hosts an Express server on port `47821`.
- Pairing requires a random code displayed as a QR payload.
- Every paired phone receives an independent random bearer token.
- JPEG/PNG uploads are validated with Electron `nativeImage`.
- Photos are written under a date hierarchy:
  `PhotoBridge/YYYY/MM/DD/HH-mm-ss-SSS.jpg`.
- Valid images are written to the Windows clipboard through Electron 45's
  asynchronous `ClipboardItem` API.
- Optional automatic paste checks the foreground process and sends `Ctrl+V`
  only when PhotoBridge is not focused.
- The renderer has no Node.js integration. IPC is exposed through a minimal
  context-isolated preload bridge.

## Mobile

- Expo/React Native provides camera capture, QR pairing, gallery import, and
  settings storage.
- Normal mode uploads the full image.
- Question mode displays a full-screen preview, lets the user drag/resize a
  crop box, and sends only the selected region.
- Uploads use `expo-file-system` `File` objects, compatible with Expo 58's
  WinterCG fetch implementation.
- Pairing and preferences are stored locally with AsyncStorage.

## Network flow

```text
Phone camera / gallery
        |
        | HTTP multipart + bearer token
        v
Desktop Express server (private LAN)
        |
        +--> validate image
        +--> save dated file
        +--> write PNG to clipboard
        +--> optional foreground Ctrl+V
```

No cloud service or third-party upload endpoint is used.
