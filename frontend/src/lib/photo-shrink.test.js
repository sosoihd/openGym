import { describe, it, expect } from 'vitest'
import { fitWithin, dataOf, jpegComplete, readWhole } from './photo-shrink.js'

const jpeg = (...tail) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, ...tail])

describe('fitWithin', () => {
  it('shrinks the long side to the limit and never upscales', () => {
    expect(fitWithin(4000, 3000, 768)).toEqual({ w: 768, h: 576 })
    expect(fitWithin(3000, 4000, 768)).toEqual({ w: 576, h: 768 })
    expect(fitWithin(500, 400, 768)).toEqual({ w: 500, h: 400 })
  })
  it('takes the base64 out of a data URL', () => {
    expect(dataOf('data:image/jpeg;base64,QUJD')).toBe('QUJD')
  })
})

describe('jpegComplete', () => {
  // SOI, an APP1 holding a thumbnail (with its own FF D9), a DQT, SOS, scan data, EOI.
  const app1 = [0xff, 0xe1, 0x00, 0x08, 0xff, 0xd8, 0x01, 0x02, 0xff, 0xd9]
  const dqt = [0xff, 0xdb, 0x00, 0x04, 0x00, 0x00]
  const sos = [0xff, 0xda, 0x00, 0x03, 0x01]
  const scan = [0x11, 0xff, 0x00, 0x22, 0xff, 0xd0, 0x33] // stuffing and a restart marker inside
  const whole = (...tail) => new Uint8Array([0xff, 0xd8, ...app1, ...dqt, ...sos, ...scan, 0xff, 0xd9, ...tail])

  it('is true for a whole image', () => {
    expect(jpegComplete(whole())).toBe(true)
  })
  it('is true with a gain map and maker data after the end (the phone in the gym test)', () => {
    expect(jpegComplete(whole(0xff, 0xd8, 0xff, 0xe0, 0x00, 0x02, 0x6a, 0x78, 0x72, 0x73, 0x00))).toBe(true)
  })
  it('is false when cut off mid-scan, though the thumbnail has an FF D9', () => {
    const cut = whole().slice(0, 2 + app1.length + dqt.length + sos.length + 4)
    expect(jpegComplete(cut)).toBe(false)
  })
  it('is false when cut off inside a segment', () => {
    expect(jpegComplete(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x10, 0x00, 1, 2]))).toBe(false)
  })
  it('does not judge other formats', () => {
    expect(jpegComplete(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toBe(true)
  })
})

describe('readWhole', () => {
  const fileOf = chunks => {
    let i = 0
    return { type: 'image/jpeg', arrayBuffer: async () => chunks[Math.min(i++, chunks.length - 1)].buffer }
  }
  it('reads again until the camera has finished writing', async () => {
    const done = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0x00, 0x02, 0x11, 0xff, 0xd9])
    const blob = await readWhole(fileOf([done.slice(0, 6), done.slice(0, 7), done]), { delay: 1 })
    expect(blob.size).toBe(9)
  })
  it('gives up with "incomplete" when it never finishes', async () => {
    await expect(readWhole(fileOf([jpeg()]), { tries: 3, delay: 1 })).rejects.toMatchObject({ code: 'incomplete' })
  })
})
