# Security

## Reporting

Please report security issues privately through GitHub Security Advisories or
the repository owner's GitHub contact method. Do not open a public issue for a
credential leak or an exploitable vulnerability.

## Local data

PhotoBridge intentionally stores the following outside this repository:

- Pairing secrets and device bearer tokens in the Electron user-data directory.
- Received photos in the configured local photo directory.
- Android pairing tokens in AsyncStorage on the paired phone.

Do not commit `%APPDATA%/PhotoBridge/config.json`, wallet exports, signing keys,
keystores, `.env` files, or build output.

## Threat model

- The desktop service is restricted to private LAN addresses.
- Pairing requires the one-time code shown by the desktop app.
- Each paired phone receives a random bearer token.
- Traffic is LAN-local HTTP. Do not use PhotoBridge on an untrusted public
  network.
- Automatic paste sends `Ctrl+V` only after checking that PhotoBridge itself is
  not the foreground application. Windows integrity boundaries may still block
  synthetic input into elevated applications.
