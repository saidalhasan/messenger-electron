# Messenger Electron

A lightweight [Electron](https://www.electronjs.org) desktop app for Facebook Messenger. It opens [messenger.com](https://www.messenger.com) in its own native window, so you can keep Messenger separate from your browser tabs — with desktop notifications, calling support, and automatic updates.

## Features

- **Dedicated Messenger window** — loads messenger.com with a desktop Chrome user agent for full web functionality.
- **Notifications and calls** — notification, camera, and microphone permissions are granted so message alerts and voice/video calls work; call windows open as popups inside the app.
- **Stays running in the background (macOS)** — closing the window hides the app instead of quitting; click the Dock icon to bring it back.
- **Remembers your window** — size and position are saved and restored on the next launch.
- **External links open in your browser** — non-Messenger links are handed off to your default browser, and file downloads prompt for a save location.
- **Automatic updates** — built with `electron-updater`; the app checks GitHub Releases for new versions, notifies you, and installs the update when you quit.
- **Single instance** — launching the app again focuses the existing window instead of opening a duplicate.
- **Native menu** — standard Edit/View/Window menus with reload, zoom, fullscreen, and developer tools.

## Installation / Usage

The app is packaged for macOS (Apple Silicon and Intel) as a `.dmg` (and `.zip`) using electron-builder. To build an installer from source:

```bash
git clone https://github.com/saidalhasan/messenger-electron.git
cd messenger-electron
npm install
npm run dist
```

This produces the `.dmg` installer in the `dist/` folder. Open the `.dmg`, drag **Messenger** to your Applications folder, and launch it — then sign in with your Facebook account as usual.

## Development

Prerequisites: [Node.js](https://nodejs.org)

```bash
npm install   # install dependencies (Electron, electron-builder, electron-updater)
npm start     # run the app in development
npm run dist  # build the macOS .dmg/.zip packages locally
```

`npm run publish` builds and publishes a release to GitHub (used for the auto-update feed) and requires a GitHub token with release permissions.

## Tech stack

- [Electron](https://www.electronjs.org) 28
- [electron-builder](https://www.electron.build) for packaging (macOS `.dmg`/`.zip`, arm64 + x64)
- [electron-updater](https://www.electron.build/auto-update) for automatic updates via GitHub Releases

> This is an unofficial wrapper around the Messenger web app and is not affiliated with Meta.
