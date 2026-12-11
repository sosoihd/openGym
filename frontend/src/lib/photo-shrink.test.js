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
  it('is true for a JPEG that ends with FF D9, padding allowed', () => {
    expect(jpegComplete(jpeg(0xff, 0xd9))).toBe(true)
    expect(jpegComplete(jpeg(0xff, 0xd9, 0, 0))).toBe(true)
  })
  it('is false for one cut off mid-write, even with an EXIF thumbnail\'s FF D9 inside', () => {
    expect(jpegComplete(jpeg(0xff, 0xd9, 0x12, 0x2e, 0x58))).toBe(false)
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
    const blob = await readWhole(fileOf([jpeg(), jpeg(9), jpeg(9, 0xff, 0xd9)]), { delay: 1 })
    expect(blob.size).toBe(10)
  })
  it('gives up with "incomplete" when it never finishes', async () => {
    await expect(readWhole(fileOf([jpeg()]), { tries: 3, delay: 1 })).rejects.toMatchObject({ code: 'incomplete' })
  })
})
