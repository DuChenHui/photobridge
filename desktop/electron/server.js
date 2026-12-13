const crypto = require('node:crypto');
const express = require('express');
const multer = require('multer');

const MAX_UPLOAD_BYTES = 32 * 1024 * 1024;
const DEFAULT_PORT = 47821;

function createPhotoServer({
  computerName,
  pairCode,
  validatePairCode,
  authenticate,
  pairDevice,
  receivePhoto,
}) {
  const app = express();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_UPLOAD_BYTES,
      files: 1,
      fields: 8,
    },
  });
  const pairAttempts = new Map();

  app.disable('x-powered-by');
  app.use((request, response, next) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.get('/api/health', (request, response) => {
    response.json({
      ok: true,
      service: 'photobridge',
      name: computerName,
      version: '1.0.0',
      time: new Date().toISOString(),
    });
  });

  app.post('/api/pair', express.json({ limit: '16kb' }), async (request, response) => {
    const remoteAddress = normalizeRemoteAddress(request.socket.remoteAddress);
    const attempt = getPairAttempt(pairAttempts, remoteAddress);
    if (attempt.blockedUntil && attempt.blockedUntil > Date.now()) {
      return response.status(429).json({ error: '尝试次数过多，请稍后再试。' });
    }

    if (!isPrivateAddress(remoteAddress)) {
      return response.status(403).json({ error: '只允许局域网设备配对。' });
    }

    const submittedCode = String(request.body?.pairCode || '').trim().toUpperCase();
    if (!validatePairCode(submittedCode)) {
      attempt.failures += 1;
      attempt.lastAttempt = Date.now();
      if (attempt.failures >= 8) {
        attempt.blockedUntil = Date.now() + 10 * 60 * 1000;
      }
      return response.status(401).json({ error: '配对码不正确，请检查电脑端显示。' });
    }

    try {
      const device = await pairDevice({
        deviceName: sanitizeDeviceName(request.body?.deviceName),
        platform: sanitizePlatform(request.body?.platform),
        remoteAddress,
      });
      pairAttempts.delete(remoteAddress);
      return response.json({
        ok: true,
        token: device.token,
        deviceId: device.id,
        desktopName: computerName,
      });
    } catch (error) {
      return response.status(500).json({ error: '电脑端无法完成配对，请稍后重试。' });
    }
  });

  app.post(
    '/api/photos',
    (request, response, next) => {
      const authHeader = request.get('authorization') || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const device = token ? authenticate(token) : null;
      if (!device) {
        return response.status(401).json({ error: '配对已失效，请在电脑端重新配对。' });
      }
      request.device = device;
      next();
    },
    upload.single('photo'),
    async (request, response) => {
      if (!request.file?.buffer?.length) {
        return response.status(400).json({ error: '没有收到照片文件。' });
      }

      try {
        const result = await receivePhoto({
          buffer: request.file.buffer,
          mimetype: request.file.mimetype || 'application/octet-stream',
          originalName: request.file.originalname || 'phone-photo.jpg',
          capturedAt: request.body?.capturedAt,
          width: parseDimension(request.body?.width),
          height: parseDimension(request.body?.height),
          device: request.device,
          remoteAddress: normalizeRemoteAddress(request.socket.remoteAddress),
        });
        return response.json({ ok: true, ...result });
      } catch (error) {
        const status = error.statusCode || 500;
        return response.status(status).json({
          error: status >= 500 ? '照片写入电脑失败，请检查保存目录。' : error.message,
        });
      }
    },
  );

  app.use((request, response) => {
    response.status(404).json({ error: '接口不存在。' });
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) {
      return next(error);
    }
    if (error instanceof multer.MulterError) {
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const message =
        error.code === 'LIMIT_FILE_SIZE' ? '照片超过 32 MB，无法接收。' : '照片上传格式不正确。';
      return response.status(status).json({ error: message });
    }
    console.error('[server]', error);
    return response.status(500).json({ error: '电脑端处理请求失败。' });
  });

  return {
    app,
    async start(preferredPort = DEFAULT_PORT, host = '0.0.0.0') {
      const listeningServer = await listenWithFallback(app, preferredPort, host, 8);
      return { port: listeningServer.address().port, host, server: listeningServer };
    },
  };
}

function listenWithFallback(app, preferredPort, host, maxAttempts) {
  return new Promise((resolve, reject) => {
    let attempts = 0;

    function tryPort(port) {
      const server = app.listen(port, host);
      const onError = (error) => {
        server.off('listening', onListening);
        if (error.code === 'EADDRINUSE' && attempts < maxAttempts) {
          attempts += 1;
          tryPort(port + 1);
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.off('error', onError);
        resolve(server);
      };
      server.once('error', onError);
      server.once('listening', onListening);
    }

    tryPort(preferredPort);
  });
}

function getPairAttempt(store, address) {
  if (!store.has(address)) {
    store.set(address, {
      failures: 0,
      lastAttempt: Date.now(),
      blockedUntil: 0,
    });
  }
  return store.get(address);
}

function normalizeRemoteAddress(address = '') {
  return address.replace(/^::ffff:/, '');
}

function isPrivateAddress(address) {
  if (!address) {
    return false;
  }
  if (address === '::1' || address === 'localhost' || address.startsWith('127.')) {
    return true;
  }
  if (address.startsWith('10.') || address.startsWith('192.168.')) {
    return true;
  }
  const match = address.match(/^172\.(\d+)\./);
  if (match) {
    const second = Number(match[1]);
    return second >= 16 && second <= 31;
  }
  if (/^(fc|fd|fe80):/i.test(address)) {
    return true;
  }
  return false;
}

function sanitizeDeviceName(value) {
  const name = String(value || '手机').replace(/[\r\n\t]/g, ' ').trim();
  return name.slice(0, 48) || '手机';
}

function sanitizePlatform(value) {
  const platform = String(value || 'mobile').toLowerCase();
  return ['android', 'ios'].includes(platform) ? platform : 'mobile';
}

function parseDimension(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number) : null;
}

function createPairCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(8);
  let code = '';
  for (const byte of bytes) {
    code += alphabet[byte % alphabet.length];
  }
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

module.exports = {
  createPairCode,
  createPhotoServer,
  isPrivateAddress,
};
