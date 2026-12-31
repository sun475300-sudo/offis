/**
 * Electron Main Process — Offis Desktop App
 *
 * Vite dev 서버 또는 빌드된 정적 파일을 로드합니다.
 * - 개발 모드: http://localhost:3000 (Vite dev server)
 * - 프로덕션: 빌드 결과물과 AI 게이트웨이를 앱 안의 로컬 서버로 제공
 */

const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { parseEnv } = require('util');
const isDev = !app.isPackaged && process.env.NODE_ENV !== 'production';

// 업무 기록은 주소(포트 포함)별로 저장되므로 포트를 바꾸면 기존 기록이 보이지 않는다.
const APP_PORT = 43180;
const distDir = path.join(__dirname, '..', 'dist');
const envFile = path.join(app.getPath('userData'), '.env');

async function startServer() {
  if (!fs.existsSync(envFile)) {
    fs.mkdirSync(path.dirname(envFile), { recursive: true });
    fs.writeFileSync(envFile, fs.readFileSync(path.join(__dirname, '..', '.env.example')));
  }
  const { startDesktopServer } = await import('../server/desktop-server.mjs');
  const env = { ...parseEnv(fs.readFileSync(envFile, 'utf8')), ...process.env };
  // The app can be started from any folder, so a relative Lab status path is resolved from the folder holding .env.
  const labStatus = (env.OFFIS_LAB_STATUS || '').trim();
  if (labStatus && !labStatus.startsWith('~') && !path.isAbsolute(labStatus)) {
    env.OFFIS_LAB_STATUS = path.resolve(path.dirname(envFile), labStatus);
  }
  await startDesktopServer({ distDir, port: APP_PORT, env, labStatusBase: path.dirname(envFile) });
}

// The icon path is referenced by the BrowserWindow options below. If
// electron/assets/icon.png is missing (clean checkout without bundled
// artwork), passing a non-existent path warns at runtime — fall back
// to undefined which uses Electron's default icon.
const iconPath = path.join(__dirname, 'assets', 'icon.png');
const resolvedIcon = fs.existsSync(iconPath) ? iconPath : undefined;

// 앱이 이미 실행 중이면 기존 창을 포커스하고 종료
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
}

let mainWindow = null;
let serverReady = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1200,
    minHeight: 700,
    title: '🏢 PIXEL OFFICE — Multi-Agent System Dashboard',
    backgroundColor: '#080c14',
    // 타이틀바 제거하고 커스텀 프레임 사용
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      // 로컬 파일 접근 허용 (파일 첨부 기능)
      webSecurity: !isDev,
    },
    icon: resolvedIcon,
    show: false, // 로딩 완료 후 표시
  });

  // 개발 모드: Vite dev server
  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    // 개발 도구 열기
    mainWindow.webContents.openDevTools({ mode: 'detach' });
  } else {
    serverReady ??= startServer();
    serverReady.then(
      () => mainWindow?.loadURL(`http://127.0.0.1:${APP_PORT}/`),
      error => {
        dialog.showErrorBox('로컬 서버를 시작하지 못했습니다', `${error.message}\n\n시뮬레이션 모드로만 엽니다. 실제 AI와 저장된 업무 기록은 사용할 수 없습니다.`);
        mainWindow?.loadFile(path.join(distDir, 'index.html'));
      },
    );
  }

  // 로딩 완료되면 부드럽게 표시
  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
    mainWindow.focus();
  });

  // 외부 링크는 기본 브라우저에서 열기
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 두 번째 인스턴스 실행 시 기존 창 포커스
app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  // quit()을 불러도 ready는 온다. 여기서 멈추지 않으면 중복 실행한 앱이 포트 오류 창을 띄운다.
  if (!gotTheLock) return;
  createWindow();

  // macOS: Dock 클릭으로 재실행
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ── 메뉴 설정 ──────────────────────────────────────────────────────────────
const template = [
  {
    label: '앱',
    submenu: [
      { label: '새로고침', accelerator: 'F5', click: () => mainWindow?.reload() },
      { label: '개발자 도구', accelerator: 'F12', click: () => mainWindow?.webContents.toggleDevTools() },
      { label: 'AI 설정 파일 위치 열기', visible: !isDev, click: () => shell.showItemInFolder(envFile) },
      { type: 'separator' },
      { label: '종료', accelerator: process.platform === 'darwin' ? 'Cmd+Q' : 'Alt+F4', click: () => app.quit() },
    ],
  },
  {
    label: '뷰',
    submenu: [
      { label: '실제 크기', accelerator: 'Ctrl+0', role: 'resetZoom' },
      { label: '확대', accelerator: 'Ctrl+=', role: 'zoomIn' },
      { label: '축소', accelerator: 'Ctrl+-', role: 'zoomOut' },
      { type: 'separator' },
      { label: '전체화면', accelerator: 'F11', role: 'togglefullscreen' },
    ],
  },
];

app.whenReady().then(() => {
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
});

// IPC: 렌더러에서 로컬 파일 경로 요청
ipcMain.handle('get-app-path', () => app.getPath('userData'));
