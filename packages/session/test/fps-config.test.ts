import { describe, expect, it } from 'vitest'
import { readFpsLimit, writeFpsLimit } from '../src/fps-config'

const FN = '[/Script/FortniteGame.FortGameUserSettings]\r\nbUseVSync=False\r\nFrameRateLimit=144.000000\r\nResolutionSizeX=1920\r\n'
const MC = 'version:3465\nmaxFps:120\nfov:0.0\n'
const OW = '[Render.13]\r\nFrameRateCap = "600"\r\nFullScreenRefresh = "144"\r\n'
const VA = '[/Script/ShooterGame.ShooterGameUserSettings]\r\nEAresBoolSettingName::LimitFramerateAlways=True\r\nEAresFloatSettingName::MaxFPS=144.000000\r\n'
const MR = '[/Script/Marvel.MarvelGameUserSettings]\r\nFrameRateLimit=140.000000\r\n'
const CS = '"config"\n{\n\t"convars"\n\t{\n\t\t"fps_max"\t\t"400"\n\t\t"sensitivity"\t\t"1.2"\n\t}\n}\n'

describe('no-admin FPS cap in game settings files', () => {
  it('reads each game\'s limit', () => {
    expect(readFpsLimit('fortnite', FN)).toBe(144)
    expect(readFpsLimit('minecraft', MC)).toBe(120)
    expect(readFpsLimit('cs2', CS)).toBe(400)
    expect(readFpsLimit('minecraft', 'fov:0.0\n')).toBeNull()
  })

  it('caps and restores without touching any other line or the line endings', () => {
    for (const [kind, text, orig] of [['overwatch', OW, 600], ['valorant', VA, 144], ['marvel_rivals', MR, 140], ['fortnite', FN, 144], ['minecraft', MC, 120], ['cs2', CS, 400]] as const) {
      const capped = writeFpsLimit(kind, text, 20)!
      expect(readFpsLimit(kind, capped)).toBe(20)
      expect(capped.split(/\r?\n/).length).toBe(text.split(/\r?\n/).length)
      expect(writeFpsLimit(kind, capped, orig)).toBe(text)
    }
    expect(writeFpsLimit('fortnite', FN, 20)).toContain('FrameRateLimit=20.000000\r\n')
    expect(writeFpsLimit('overwatch', OW, 20)).toContain('FrameRateCap = "20"\r\n')
    expect(writeFpsLimit('valorant', VA, 20)).toContain('MaxFPS=20.000000\r\n')
  })

  it('adds the line when missing, and removes it again to restore "not set"', () => {
    const fn = '[/Script/FortniteGame.FortGameUserSettings]\r\nbUseVSync=False\r\n'
    const mr = '[/Script/Marvel.MarvelGameUserSettings]\r\nbUseVSync=False\r\n'
    const mc = 'fov:0.0\n'
    const cs = '"config"\n{\n\t"convars"\n\t{\n\t\t"sensitivity"\t\t"1.2"\n\t}\n}\n'
    for (const [kind, text] of [['marvel_rivals', mr], ['fortnite', fn], ['minecraft', mc], ['cs2', cs]] as const) {
      const capped = writeFpsLimit(kind, text, 15)!
      expect(readFpsLimit(kind, capped)).toBe(15)
      expect(writeFpsLimit(kind, capped, null)).toBe(text)
    }
  })

  it('leaves files it does not recognise alone', () => {
    expect(writeFpsLimit('fortnite', '[Other]\nx=1\n', 20)).toBeNull()
    expect(writeFpsLimit('cs2', 'garbage', 20)).toBeNull()
    expect(writeFpsLimit('overwatch', '[Render.13]\nFullScreenRefresh = "144"\n', 20)).toBeNull()
  })
})
