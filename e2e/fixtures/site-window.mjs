// A plain browser window for the website tests, so they need no second browser install: Electron's own Chromium.
import { BrowserWindow, app } from 'electron'

app.commandLine.appendSwitch('use-fake-device-for-media-stream')
app.commandLine.appendSwitch('use-fake-ui-for-media-stream')
app.commandLine.appendSwitch('enable-unsafe-swiftshader')
app.setPath('userData', process.env.SITE_USER_DATA)
void app.whenReady().then(() => new BrowserWindow({ width: 1366, height: 860 }).loadURL(process.env.SITE_URL))
