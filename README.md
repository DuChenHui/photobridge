# PhotoBridge

[![CI](https://github.com/DuChenHui/photobridge/actions/workflows/ci.yml/badge.svg)](https://github.com/DuChenHui/photobridge/actions/workflows/ci.yml)

PhotoBridge 是一个局域网照片直传工具。手机拍照或选择照片后，照片会发送到同一 Wi-Fi 下的电脑，自动进入 Windows 剪贴板并按日期归档。

照片不经过云端，适合把手机扫描、题目、文档或生活照片快速送到电脑。

![桌面端](docs/screenshots/desktop.png)

| 手机拍照 | 题目框选 |
| --- | --- |
| ![手机拍照](docs/screenshots/mobile-camera.png) | ![题目框选](docs/screenshots/mobile-question-crop.png) |

## 功能

- 手机与电脑在同一局域网内扫码配对
- 拍照后自动上传，无需经过微信、网盘或云服务
- 图片校验后写入 Windows 剪贴板
- 按 `年/月/日` 和拍摄时间归档
- 可选“前台自动粘贴”：照片进入剪贴板后，自动向当前非 PhotoBridge 的前台应用发送 `Ctrl+V`
- 手机普通模式与题目模式
- 题目模式全屏框选，支持移动选框、拖动四角调整
- 题目框选默认需要确认，也可关闭确认并在松手后直接裁剪发送
- 拍照设置支持静音快门
- 局域网设备令牌鉴权，电脑端可撤销单个设备
- Electron 托盘运行，关闭窗口后仍可接收照片

## 下载

预编译安装文件发布在仓库的 **GitHub Releases** 页面：

- [PhotoBridge Windows Portable](https://github.com/DuChenHui/photobridge/releases/download/v1.0.4/PhotoBridge-Windows-1.0.2-Portable.exe)
- [PhotoBridge Android APK](https://github.com/DuChenHui/photobridge/releases/download/v1.0.4/PhotoBridge-Android-1.0.4.apk)
- [全部 Releases](https://github.com/DuChenHui/photobridge/releases)

Android APK 当前使用本地调试证书签名，适合自用和侧载，不用于 Google Play 发布。

## 使用

1. 在电脑上运行 Windows 便携版。
2. Windows 首次询问防火墙权限时，允许“专用网络”访问。
3. 在 Android 手机上安装 APK。
4. 确保手机与电脑连接同一个 Wi-Fi。
5. 手机扫描电脑端二维码。
6. 拍照或从相册选择照片。

默认保存位置：

```text
%USERPROFILE%\Pictures\PhotoBridge\YYYY\MM\DD\
```

保存目录可在电脑端修改。

### 题目模式

在手机相机页顶部切换到“题目”：

1. 拍照或选择图片。
2. 照片全屏显示，周围变暗，屏幕四角显示框选引导。
3. 在题目区域拖动。
4. 松手后可移动选框或拖动四角继续调整。
5. 点击“发送题目”，只上传框选区域。

打开相机设置并关闭“框选后需要确认”后，拖动松手会自动裁剪并发送。

相机设置中的“拍照静音”只控制应用内拍照的快门声，不修改手机系统音量或其他应用。

### 自动粘贴

电脑端默认开启“接收后自动粘贴”：

- 照片先写入剪贴板。
- 如果前台不是 PhotoBridge，电脑端会发送 `Ctrl+V`。
- 如果 PhotoBridge 自己在前台，自动粘贴会跳过。
- 可在电脑端“已配对设备”区域关闭此功能。

Windows 的权限隔离可能阻止普通权限程序向管理员权限应用注入按键。此时照片仍在剪贴板中，可手动粘贴。

## 项目结构

```text
.
├─ desktop/                  Electron 桌面端
│  ├─ electron/             主进程、HTTP 服务、剪贴板与自动粘贴
│  ├─ renderer/             桌面界面
│  └─ test/                 服务与渲染测试
├─ mobile/                   Expo / React Native 手机端
│  └─ src/
│     ├─ api.ts             配对与上传
│     ├─ storage.ts         本地配对和偏好
│     └─ screens/           相机、配对、题目框选界面
├─ docs/                    架构文档与截图
└─ .github/workflows/       CI
```

## 本地开发

需要 Node.js 22 或更新的受支持 LTS 版本。

### 桌面端

```powershell
cd desktop
npm install
npm start
npm test
npm run dist
```

### 手机端

```powershell
cd mobile
npm install
npm run typecheck
npm start
```

生成 Android 原生工程：

```powershell
cd mobile
npx expo prebuild --platform android --clean --no-install
cd android
.\gradlew.bat assembleRelease
```

Windows 构建 Android 原生依赖时可能受 260 字符路径限制。建议将工程放在短路径，并使用 Ninja 1.13.2 或更高版本。

## 安全与隐私

- 配对必须使用电脑端显示的随机配对码。
- 每台手机使用独立随机 Bearer Token。
- 服务拒绝非私有局域网地址。
- 仓库不包含配对令牌、本机配置、照片、签名密钥或安装产物。
- 手机与电脑之间使用局域网 HTTP，请只在可信 Wi-Fi 中使用。

更多细节见 [SECURITY.md](SECURITY.md) 和 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 已知限制

- 当前主要面向 Windows 电脑端与 Android 手机端。
- 路由器开启 AP 隔离或访客网络隔离时，两端无法互相访问。
- 桌面端未配置商业代码签名证书，Windows 可能显示未知发布者提示。
- 自动粘贴无法绕过 Windows 管理员权限隔离。

## License

[MIT](LICENSE)
