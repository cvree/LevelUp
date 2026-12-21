// A stand-in "phone" for the phone camera test: a plain browser window with Chromium's synthetic camera that
// opens the QR link. It accepts LevelUp's self-made certificate the way a phone does after the one-time warning.
// Test-only; never part of the app.
import { app, BrowserWindow } from 'electron'

app.commandLine.appendSwitch('use-fake-device-for-media-stream')
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
app.commandLine.appendSwitch('ignore-certificate-errors')
app.setPath('userData', process.env.FAKE_PHONE_DATA)

app.whenReady().then(() => {
  const win = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { contextIsolation: true, sandbox: true, backgroundThrottling: false } })
  win.loadURL(process.env.FAKE_PHONE_URL)
})
app.on('window-all-closed', () => app.quit())
