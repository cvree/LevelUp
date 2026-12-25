import { useEffect, useState } from 'react'
import type { PhoneStatus } from '@shared/ipc'
import { CameraService } from '../camera/CameraService'
import { engine } from '../engine/engine'
import { useApp } from '../engine/store'
import * as C from '../state/controller'
import { useStore } from '../state/store'
import { Sheet } from '../ui/kit'

/** A QR code drawn from the modules main computed (dark = true), with a quiet zone. */
export function QrCode({ qr, label, testId }: { qr: boolean[][]; label: string; testId: string }): React.JSX.Element {
  return (
    <svg className="phone-qr" viewBox={`-4 -4 ${qr.length + 8} ${qr.length + 8}`} role="img" aria-label={label} data-testid={testId} shapeRendering="crispEdges">
      <rect x={-4} y={-4} width={qr.length + 8} height={qr.length + 8} className="qr-light" />
      <path className="qr-dark" d={qr.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ''))).join('')} />
    </svg>
  )
}

/**
 * Use your phone as a camera: scan a QR code, the phone opens a page in its browser (no app), and its camera
 * streams to this PC over the home Wi-Fi. Switching it on is the user's choice here; it stays on (and the phone
 * can reconnect) until it's switched off. Webcam apps stay listed below for anyone who prefers them.
 */
export function PhoneHelp({ open, onClose }: { open: boolean; onClose: () => void }): React.JSX.Element {
  const p = useStore((s) => s.settings.phoneCamera)
  const phoneConnected = useApp((s) => s.phoneConnected)
  const [status, setStatus] = useState<PhoneStatus | null>(null)
  useEffect(() => {
    if (!open) return
    let live = true
    void window.readyup.phoneCameraStatus().then((st) => { if (live) setStatus(st) })
    return () => { live = false }
  }, [open, p.enabled, p.port])
  const connected = p.enabled && phoneConnected
  const turnOn = (): void => void C.updateSettings({ phoneCamera: { ...p, enabled: true } })
  const qr = p.enabled ? status?.qr : null

  return (
    <Sheet
      open={open}
      title="Use your phone as a camera"
      onClose={onClose}
      wide
      actions={p.enabled ? (
        <>
          <button className="btn ghost" onClick={() => void C.updateSettings({ phoneCamera: { ...p, enabled: false } })}>Turn off phone camera</button>
          <button className="btn primary" autoFocus onClick={onClose}>{connected ? 'Done' : 'Close'}</button>
        </>
      ) : (
        <>
          <button className="btn ghost" onClick={onClose}>Not now</button>
          <button className="btn primary" autoFocus onClick={turnOn}>Show the QR code</button>
        </>
      )}
    >
      {!p.enabled && (
        <p>Scan a code with your phone. It opens in Safari or Chrome, no app needed, and sends its camera to this PC over your Wi-Fi.</p>
      )}
      {p.enabled && (
        <div className="phone-cam">
          {qr ? <QrCode qr={qr} label="QR code for the phone camera" testId="phone-camera-qr" /> : !status?.error && <p className="fine">Starting…</p>}
          <div className="phone-cam-steps">
            <ol className="phone-steps">
              <li>Put your phone on the same Wi-Fi as this PC.</li>
              <li>Point its camera at the code and tap the link.</li>
              <li>It says the connection isn't private: that's LevelUp's own certificate, made on this PC. Tap <strong>Show Details</strong> → <strong>visit this website</strong> (iPhone) or <strong>Advanced</strong> → <strong>Proceed</strong> (Android). Only the first time.</li>
              <li>Tap <strong>Start camera</strong> and allow it. LevelUp switches to it by itself.</li>
              <li>Stand it on its side, 2–3 m away, side-on, around hip height. Any way up: it turns the picture itself so you're always upright here, even with rotation lock on.</li>
            </ol>
            {status?.error && <p className="fine warn" role="alert">{status.error}</p>}
            {connected
              ? <p className="fine ok" role="status" data-testid="phone-camera-live">Your phone is the camera now. Stand it on its side, 2–3 m away, side-on, around hip height.</p>
              : status?.running && <p className="fine" role="status">Waiting for your phone. If Windows asks, allow LevelUp on <strong>private networks</strong>.</p>}
          </div>
        </div>
      )}
      <p className="fine">The picture goes straight from your phone to this PC on your home network. It never goes online, and nothing is saved unless you switch on highlight videos. A new pairing code (Settings → Phone) unpairs every phone.</p>
      {p.enabled && (
        <details className="phone-other">
          <summary>Not connecting?</summary>
          <ul className="plain">
            <li>Phone and PC on the same Wi-Fi. Guest networks and VPNs keep them apart.</li>
            <li>Windows firewall: allow LevelUp on <strong>Private networks</strong> (Windows Security → Firewall → Allow an app through firewall).</li>
            <li>Made a new code in Settings → Phone? Scan this QR code again.</li>
          </ul>
        </details>
      )}
      <details className="phone-other">
        <summary>Other ways: webcam apps and USB</summary>
        <ul className="plain">
          <li><strong>iPhone:</strong> webcam apps like Camo, iVCam or DroidCam (on both phone and PC).</li>
          <li><strong>Android 14 or newer:</strong> plug in with USB and choose "Webcam" in the USB notification.</li>
          <li><strong>Android on Windows 11:</strong> Phone Link can use the phone as a connected camera.</li>
        </ul>
        <p className="fine">When one of those shows up in the camera list, choose it. Those apps have their own terms and privacy policies.</p>
      </details>
    </Sheet>
  )
}

/**
 * The camera list, with the phone always in it: most webcams can't see a whole body on the floor, so the phone is a
 * first-class choice, not a setting to hunt for. Picking it before a phone is connected opens the QR code; once the
 * phone streams, LevelUp switches to it by itself.
 */
export function CameraPicker({ disabled = false }: { disabled?: boolean }): React.JSX.Element {
  const devices = useApp((s) => s.devices)
  const camera = useApp((s) => s.camera)
  const phoneConnected = useApp((s) => s.phoneConnected)
  const [help, setHelp] = useState(false)
  const others = devices.filter((d) => d.deviceId !== CameraService.PHONE_ID)
  const pick = (id: string): void => {
    if (id !== CameraService.PHONE_ID) return void engine.selectCamera(id)
    if (phoneConnected) return void engine.selectCamera(id)
    setHelp(true)
  }
  return (
    <>
      <select value={camera.deviceId ?? ''} onChange={(e) => pick(e.target.value)} disabled={disabled} data-testid="camera-picker">
        {others.length === 0 && camera.deviceId !== CameraService.PHONE_ID && <option value="">No webcam found</option>}
        {others.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}
        <option value={CameraService.PHONE_ID}>{phoneConnected ? CameraService.PHONE_LABEL : `${CameraService.PHONE_LABEL}: scan to connect`}</option>
      </select>
      <PhoneHelp open={help} onClose={() => setHelp(false)} />
    </>
  )
}
