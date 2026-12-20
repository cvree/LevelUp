import { CameraService, type CameraDevice } from './CameraService'

/** How the phone camera shows up in the camera list. */
export const PHONE_DEVICE: CameraDevice = { deviceId: CameraService.PHONE_ID, label: CameraService.PHONE_LABEL }

/** A phone that drops off the Wi-Fi gets this long to come back before LevelUp goes back to the webcam. */
const LOST_AFTER_MS = 4000

/**
 * The PC end of the phone camera. A phone that scanned the QR code sends a WebRTC offer (through main, over
 * HTTPS on the home network); this answers it and holds the phone's video as a MediaStream that the camera
 * service can use like any webcam. No STUN or TURN servers: only home-network addresses are tried, so the
 * video can't leave the network. Nothing is recorded. One phone at a time; a new one replaces the old.
 */
export class PhoneLink {
  stream: MediaStream | null = null
  private pc: RTCPeerConnection | null = null
  private lostTimer: number | null = null
  private readonly listeners = new Set<(stream: MediaStream | null) => void>()

  constructor() {
    window.readyup.onPhoneCameraOffer((o) => void this.answer(o.id, o.sdp))
  }

  /** Called with the phone's stream when one connects, and with null when it's gone. */
  onChange(fn: (stream: MediaStream | null) => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private async answer(id: number, sdp: string): Promise<void> {
    let pc: RTCPeerConnection | null = null
    try {
      pc = new RTCPeerConnection({ iceServers: [] })
      const self = pc
      let remote: MediaStream | null = null
      self.ontrack = (e) => {
        remote = e.streams[0] ?? new MediaStream([e.track])
        if (self.connectionState === 'connected') this.connected(self, remote)
      }
      self.onconnectionstatechange = () => {
        if (this.pc !== self) return
        const s = self.connectionState
        if (s === 'connected' && remote) this.connected(self, remote)
        else if (s === 'failed' || s === 'closed') this.lost(self, 0)
        else if (s === 'disconnected') this.lost(self, LOST_AFTER_MS)
      }
      await self.setRemoteDescription({ type: 'offer', sdp })
      if (!self.getTransceivers().some((t) => t.receiver.track.kind === 'video')) throw new Error('No video in offer')
      await self.setLocalDescription(await self.createAnswer())
      await gathered(self)
      const old = this.pc
      this.pc = self
      old?.close()
      window.readyup.log('phone_camera.answered', {})
      await window.readyup.phoneCameraAnswer(id, self.localDescription?.sdp ?? null)
    } catch (err) {
      pc?.close()
      window.readyup.log('phone_camera.answer_failed', { message: err instanceof Error ? err.message.slice(0, 200) : 'unknown' })
      await window.readyup.phoneCameraAnswer(id, null)
    }
  }

  private connected(pc: RTCPeerConnection, stream: MediaStream): void {
    if (this.pc !== pc) return
    if (this.lostTimer !== null) window.clearTimeout(this.lostTimer)
    this.lostTimer = null
    if (this.stream === stream) return
    this.stream = stream
    window.readyup.log('phone_camera.connected', {})
    this.emit()
  }

  private lost(pc: RTCPeerConnection, afterMs: number): void {
    if (this.lostTimer !== null) return
    this.lostTimer = window.setTimeout(() => {
      this.lostTimer = null
      if (this.pc !== pc || pc.connectionState === 'connected') return
      pc.close()
      this.pc = null
      if (!this.stream) return
      this.stream = null
      window.readyup.log('phone_camera.lost', {})
      this.emit()
    }, afterMs)
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.stream)
  }
}

function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === 'complete') return resolve()
    const t = window.setTimeout(resolve, 2500)
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        window.clearTimeout(t)
        resolve()
      }
    })
  })
}
