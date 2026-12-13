const assert = require('node:assert/strict');
const test = require('node:test');

const { createPhotoServer, isPrivateAddress } = require('../electron/server');

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
  'base64',
);

test('detects private LAN addresses', () => {
  assert.equal(isPrivateAddress('192.168.1.12'), true);
  assert.equal(isPrivateAddress('10.0.0.8'), true);
  assert.equal(isPrivateAddress('172.20.4.3'), true);
  assert.equal(isPrivateAddress('172.32.4.3'), false);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
});

test('pairs once, authenticates uploads, and returns metadata', async (t) => {
  const pairCode = 'AB12-CD34';
  const expectedToken = 'device-token-123';
  let paired = false;
  let received = null;

  const service = createPhotoServer({
    computerName: 'TEST-PC',
    pairCode,
    validatePairCode: (submitted) => submitted === pairCode,
    authenticate: (token) => (token === expectedToken ? { id: 'device-1', name: 'Android' } : null),
    pairDevice: async ({ deviceName, platform }) => {
      paired = true;
      assert.equal(deviceName, 'Pixel');
      assert.equal(platform, 'android');
      return { id: 'device-1', token: expectedToken };
    },
    receivePhoto: async (payload) => {
      received = payload;
      assert.equal(payload.buffer.toString('base64'), TINY_PNG.toString('base64'));
      assert.equal(payload.device.id, 'device-1');
      return {
        id: 'photo-1',
        fileName: '12-30-00-000.jpg',
        folder: '2026/12/13',
        clipboard: true,
        receivedAt: '2026-12-13T04:30:00.000Z',
      };
    },
  });

  const { port, server } = await service.start(0, '127.0.0.1');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const baseUrl = `http://127.0.0.1:${port}`;

  const health = await fetch(`${baseUrl}/api/health`);
  assert.equal(health.status, 200);
  assert.equal((await health.json()).name, 'TEST-PC');

  const rejected = await fetch(`${baseUrl}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairCode: 'WRONG-CODE', deviceName: 'Pixel', platform: 'android' }),
  });
  assert.equal(rejected.status, 401);

  const pairing = await fetch(`${baseUrl}/api/pair`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pairCode, deviceName: 'Pixel', platform: 'android' }),
  });
  assert.equal(pairing.status, 200);
  assert.deepEqual(await pairing.json(), {
    ok: true,
    token: expectedToken,
    deviceId: 'device-1',
    desktopName: 'TEST-PC',
  });
  assert.equal(paired, true);

  const unauthorized = new FormData();
  unauthorized.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'photo.png');
  const unauthorizedResponse = await fetch(`${baseUrl}/api/photos`, {
    method: 'POST',
    body: unauthorized,
  });
  assert.equal(unauthorizedResponse.status, 401);

  const form = new FormData();
  form.append('photo', new Blob([TINY_PNG], { type: 'image/png' }), 'photo.png');
  form.append('capturedAt', '2026-12-13T04:29:59.000Z');
  const upload = await fetch(`${baseUrl}/api/photos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${expectedToken}` },
    body: form,
  });
  assert.equal(upload.status, 200);
  const result = await upload.json();
  assert.equal(result.ok, true);
  assert.equal(result.clipboard, true);
  assert.equal(result.folder, '2026/12/13');
  assert.ok(received);
});
