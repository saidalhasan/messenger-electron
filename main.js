const {
  app,
  BrowserWindow,
  shell,
  session,
  Tray,
  Menu,
  nativeImage,
} = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('path');

let mainWindow = null;
let tray = null;
let persistSession = null;
let isFlushingBeforeQuit = false;
app.isQuiting = false;

// ম্যাকের নোটিফিকেশন সেন্টারে অ্যাপের সঠিক নাম দেখানোর জন্য
app.name = 'Messenger';
app.setAppUserModelId('com.messenger.electron');

// ===============================
// Persistent user data (login cache)
// Must be set BEFORE requestSingleInstanceLock()
// ===============================
app.setPath('userData', path.join(app.getPath('home'), '.messenger-electron'));

// ===============================
// Single-instance lock (prevents concurrent SQLite Cookies lock/loss)
// ===============================
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

// ===============================
// Consistent Chrome User-Agent matching the bundled Chromium version
// (avoids User-Agent vs Sec-CH-UA / Service Worker mismatch)
// ===============================
const CHROME_VERSION = process.versions.chrome || '142.0.0.0';
const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) ' +
  'AppleWebKit/537.36 (KHTML, like Gecko) ' +
  `Chrome/${CHROME_VERSION} Safari/537.36`;

app.userAgentFallback = USER_AGENT;

const TRUSTED_HOST_RE =
  /(^|\.)(messenger\.com|facebook\.com|fbsbx\.com|fbcdn\.net)$/i;
const AUTH_DOMAIN_RE = /(^|\.)(messenger\.com|facebook\.com)$/i;
const AUTH_COOKIE_NAMES = new Set(['c_user', 'xs']);
const NINETY_DAYS_SEC = 90 * 24 * 60 * 60;

const ALLOWED_PERMISSIONS = new Set([
  'media',
  'notifications',
  'storage-access',
  'top-level-storage-access',
  'background-sync',
  'clipboard-read',
  'clipboard-sanitized-write',
  'fullscreen',
  'display-capture',
  'speaker-selection',
  'mediaKeySystem',
  'window-management',
]);

const IN_APP_POPUP_RE =
  /^https:\/\/([^/]+\.)?(messenger\.com|facebook\.com)\/(login|checkpoint|two_step_verification|twofactor|dialog\/oauth|groupcall|call|videocall|auth)/i;

function isTrustedOrigin(originOrUrl) {
  if (!originOrUrl) return true;
  try {
    const { hostname } = new URL(originOrUrl);
    return TRUSTED_HOST_RE.test(hostname);
  } catch {
    return false;
  }
}

// ===============================
// Configure persistent session once
// ===============================
function setupPersistentSession() {
  if (persistSession) return persistSession;

  persistSession = session.fromPartition('persist:messenger');
  persistSession.setUserAgent(USER_AGENT);

  // Permissions: allow media, notifications, Storage Access API (SSO cookies),
  // background sync, clipboard, and calling features on trusted Meta origins.
  persistSession.setPermissionRequestHandler(
    (_webContents, permission, callback, details) => {
      const origin =
        details?.requestingUrl || details?.securityOrigin || '';
      if (ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(origin)) {
        callback(true);
      } else {
        callback(false);
      }
    },
  );

  persistSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin, details) => {
      const origin =
        requestingOrigin ||
        details?.embeddingOrigin ||
        details?.requestingUrl ||
        '';
      if (ALLOWED_PERMISSIONS.has(permission) && isTrustedOrigin(origin)) {
        return true;
      }
      return false;
    },
  );

  // Ensure Messenger/Facebook auth cookies (c_user, xs) are always persisted
  // to disk even if issued as session-only cookies, and flush immediately.
  const upgradingCookies = new Set();
  persistSession.cookies.on('changed', async (_event, cookie, _cause, removed) => {
    if (
      !AUTH_COOKIE_NAMES.has(cookie.name) ||
      !AUTH_DOMAIN_RE.test(cookie.domain || '')
    ) {
      return;
    }

    if (removed) {
      persistSession.cookies.flushStore().catch(() => {});
      return;
    }

    if (!cookie.value || cookie.value === 'deleted') {
      return;
    }

    if (cookie.session) {
      const key = `${cookie.domain}|${cookie.name}|${cookie.value}`;
      if (upgradingCookies.has(key)) return;
      upgradingCookies.add(key);

      try {
        const cleanDomain = cookie.domain.replace(/^\./, '');
        const cookieDetails = {
          url: `https://${cleanDomain}${cookie.path || '/'}`,
          name: cookie.name,
          value: cookie.value,
          path: cookie.path || '/',
          secure: Boolean(cookie.secure),
          httpOnly: Boolean(cookie.httpOnly),
          expirationDate: Math.floor(Date.now() / 1000) + NINETY_DAYS_SEC,
        };
        if (!cookie.hostOnly && cookie.domain) {
          cookieDetails.domain = cookie.domain;
        }
        if (cookie.sameSite && cookie.sameSite !== 'unspecified') {
          cookieDetails.sameSite = cookie.sameSite;
        }
        await persistSession.cookies.set(cookieDetails);
      } catch (err) {
        console.error('Failed to persist auth cookie:', cookie.name, err);
      } finally {
        setTimeout(() => upgradingCookies.delete(key), 2000);
      }
    }

    persistSession.cookies.flushStore().catch(() => {});
  });

  return persistSession;
}

// ===============================
// Create main window
// ===============================
function createWindow() {
  if (mainWindow) return;

  const ses = setupPersistentSession();

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    webPreferences: {
      session: ses,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      autoplayPolicy: 'no-user-gesture-required',
      additionalArguments: ['--disable-site-isolation-trials'],
    },
  });

  mainWindow.webContents.setUserAgent(USER_AGENT);
  mainWindow.loadURL('https://www.messenger.com');

  // Default "Keep me signed in" checkbox to checked on the login page
  // so Meta issues long-lived persistent login tokens.
  const ensureKeepSignedInChecked = () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const url = mainWindow.webContents.getURL();
    if (!/^https:\/\/(www\.)?(messenger|facebook)\.com\//i.test(url)) return;

    mainWindow.webContents
      .executeJavaScript(
        `(() => {
          const cb = document.querySelector('input[type="checkbox"][name="persistent"]');
          if (cb && !cb.checked && !cb.dataset.electronAutoChecked) {
            cb.dataset.electronAutoChecked = '1';
            cb.click();
            if (!cb.checked) {
              cb.checked = true;
              cb.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }
        })();`,
      )
      .catch(() => {});
  };

  mainWindow.webContents.on('did-finish-load', ensureKeepSignedInChecked);
  mainWindow.webContents.on('did-navigate-in-page', ensureKeepSignedInChecked);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  // ===============================
  // Unread Badge Count Logic
  // ===============================
  mainWindow.on('page-title-updated', (event, title) => {
    event.preventDefault();
    const unreadCountMatch = title.match(/^\((\d+)\)/);
    if (unreadCountMatch) {
      const count = parseInt(unreadCountMatch[1], 10);
      app.setBadgeCount(count);
    } else {
      app.setBadgeCount(0);
    }
  });

  mainWindow.on('close', e => {
    if (!app.isQuiting) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  // Keep auth/2FA/calling popups inside Electron with the same session;
  // open regular shared links in the default browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === 'about:blank' || IN_APP_POPUP_RE.test(url)) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 900,
          height: 700,
          webPreferences: {
            session: ses,
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: false,
            autoplayPolicy: 'no-user-gesture-required',
          },
        },
      };
    }
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('did-create-window', childWindow => {
    childWindow.webContents.setUserAgent(USER_AGENT);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ===============================
// Focus existing window on second launch
// ===============================
app.on('second-instance', () => {
  if (!mainWindow) {
    createWindow();
  } else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

// ===============================
// App ready
// ===============================
if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
    setupPersistentSession();
    createWindow();

    // Tray setup
    const iconPath = path.join(__dirname, 'assets/tray.png');
    const trayIcon = nativeImage
      .createFromPath(iconPath)
      .resize({ width: 16, height: 16 });

    tray = new Tray(trayIcon);
    tray.setToolTip('Messenger');

    tray.setContextMenu(
      Menu.buildFromTemplate([
        {
          label: 'Open Messenger',
          click: () => {
            if (!mainWindow) {
              createWindow();
            } else {
              mainWindow.show();
            }
          },
        },
        { type: 'separator' },
        {
          label: 'Quit',
          click: () => {
            app.isQuiting = true;
            app.quit();
          },
        },
      ]),
    );

    autoUpdater.checkForUpdatesAndNotify().catch(err => {
      console.warn('Auto-update check skipped:', err?.message || err);
    });
  });
}

app.on('activate', () => {
  if (!mainWindow) {
    createWindow();
  } else {
    mainWindow.show();
  }
});

app.on('before-quit', async e => {
  app.isQuiting = true;
  if (!isFlushingBeforeQuit && persistSession) {
    isFlushingBeforeQuit = true;
    e.preventDefault();
    try {
      await persistSession.cookies.flushStore();
    } catch (err) {
      console.error('Failed to flush cookies before quit:', err);
    }
    app.quit();
  }
});

app.on('window-all-closed', () => {});
