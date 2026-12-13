const fs = require('node:fs');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');
const QRCode = require('qrcode');

async function capture() {
  const qrDataUrl = await QRCode.toDataURL(
    'photobridge://pair?url=http%3A%2F%2F192.0.2.28%3A47821&code=AB12-CD34&name=DEMO-PC',
    { width: 320, margin: 1, color: { dark: '#14241FFF', light: '#FFFFFFFF' } },
  );
  const preview =
    'data:image/svg+xml;base64,' +
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560">' +
        '<rect width="800" height="560" fill="#b8d8ce"/>' +
        '<rect x="0" y="330" width="800" height="230" fill="#5b8f7e"/>' +
        '<circle cx="610" cy="125" r="72" fill="#f5d58a"/>' +
        '<path d="M0 390 L180 230 L330 390 L490 205 L800 455 V560 H0Z" fill="#2d5d51"/>' +
        '<path d="M0 465 L170 350 L305 455 L465 310 L800 500 V560 H0Z" fill="#173b33"/>' +
      '</svg>',
    ).toString('base64');

  const preload = path.join(__dirname, 'capture-preload.js');
  const renderer = path.join(__dirname, '..', 'renderer', 'index.html');
  const window = new BrowserWindow({
    width: 1260,
    height: 800,
    show: false,
    backgroundColor: '#f4f6f3',
    webPreferences: {
      preload,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      additionalArguments: [`--test-qr=${Buffer.from(qrDataUrl).toString('base64')}`, `--test-preview=${Buffer.from(preview).toString('base64')}`],
    },
  });

  await window.loadFile(renderer);
  await new Promise((resolve) => setTimeout(resolve, 700));
  const image = await window.webContents.capturePage();
  const output = path.resolve(__dirname, '..', '..', 'work', 'desktop-preview.png');
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, image.toPNG());
  console.log(output);
  window.destroy();
  app.quit();
}

app.whenReady().then(capture).catch((error) => {
  console.error(error);
  app.exit(1);
});
