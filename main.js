const { app, BrowserWindow, shell, session, Tray, Menu } = require('electron')
const { autoUpdater } = require('electron-updater')
const path = require('path')

let mainWindow
let tray

// 🔐 Persistent cache (login থাকবে)
app.setPath(
  'userData',
  path.join(app.getPath('home'), '.messenger-electron')
)

function createWindow() {
  const persistSession = session.fromPartition('persist:messenger')

  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      session: persistSession,

      // 🔴 CRITICAL FOR MESSENGER CALLING
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false,
      autoplayPolicy: 'no-user-gesture-required',

      // 🔴 Facebook Messenger WebRTC fix
      additionalArguments: ['--disable-site-isolation-trials']
    }
  })

  // 🔴 User-Agent override (Electron detection bypass)
  mainWindow.webContents.setUserAgent(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36'
  )

  mainWindow.loadURL('https://www.messenger.com')

  // Close → hide (background run)
  mainWindow.on('close', (e) => {
    if (!app.isQuiting) {
      e.preventDefault()
      mainWindow.hide()
    }
  })

  // External links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http')) shell.openExternal(url)
    return { action: 'deny' }
  })
}

// 🎤 Camera / Microphone permission (MANDATORY)
app.on('web-contents-created', (_, contents) => {
  contents.session.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      if (permission === 'media') {
        callback(true)
      } else {
        callback(false)
      }
    }
  )
})

app.whenReady().then(() => {
  createWindow()

  // 🔔 Tray
  tray = new Tray(path.join(__dirname, 'assets/tray.png'))
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Messenger', click: () => mainWindow.show() },
      {
        label: 'Quit',
        click: () => {
          app.isQuiting = true
          app.quit()
        }
      }
    ])
  )

  // 🔄 AUTO UPDATE (GitHub Releases)
  autoUpdater.checkForUpdatesAndNotify()
})
