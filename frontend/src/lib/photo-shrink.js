// A camera photo, made small enough to send: at most `max` px on the long side, JPEG. Drawing it
// on a canvas and encoding that drops the EXIF block, so no GPS position or device details leave
// the phone with it (swap by photo, docs/dev/PHOTO_SWAP.md).

/** The size to draw at: the long side at most `max`, never upscaled. */
export function fitWithin(w, h, max) {
  const s = Math.min(1, max / Math.max(w || 1, h || 1))
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) }
}

/** The base64 part of a data URL. */
export const dataOf = url => String(url || '').replace(/^data:[^,]*,/, '')

// Some Android camera apps hand the photo over before they have finished writing it: the bottom
// of the picture is then missing (grey, or black once drawn). So the main image is followed
// through its segments to its own end marker (FF D9). The end of the file proves nothing: phones
// append an HDR gain map (a second JPEG) and maker data after it, and an EXIF thumbnail has an
// FF D9 of its own near the start. Other formats are not checked.
const isJpeg = b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8
/** Whether the main image of a JPEG is all there, whatever follows it. */
export function jpegComplete(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (!isJpeg(b)) return true
  const n = b.length
  let pos = 2
  while (pos + 1 < n) {
    if (b[pos] !== 0xff) return false
    const m = b[pos + 1]
    if (m === 0xff) { pos += 1; continue }                       // fill byte
    if (m === 0xd9) return true                                  // the main image's end
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { pos += 2; continue }
    if (pos + 3 >= n) return false
    const len = (b[pos + 2] << 8) | b[pos + 3]
    pos += 2 + len                                                // a segment: APPn, DQT, SOF, DHT...
    if (pos > n) return false
    if (m === 0xda) {
      // Scan data runs to the next marker that is not stuffing (FF 00) or a restart (FF D0-D7).
      while (pos + 1 < n && !(b[pos] === 0xff && b[pos + 1] !== 0x00 && !(b[pos + 1] >= 0xd0 && b[pos + 1] <= 0xd7))) pos++
    }
  }
  return false
}

const wait = ms => new Promise(r => setTimeout(r, ms))

/** The photo's bytes once they are all there; throws { code: 'incomplete' } if they never are. */
export async function readWhole(file, { tries = 8, delay = 500 } = {}) {
  let buf = null
  for (let i = 0; i < tries; i++) {
    buf = new Uint8Array(await file.arrayBuffer())
    if (jpegComplete(buf)) return new Blob([buf], { type: file.type || 'image/jpeg' })
    await wait(delay)
  }
  throw Object.assign(new Error('the photo was not fully saved'), { code: 'incomplete' })
}

async function decode(file) {
  // createImageBitmap honours the EXIF orientation where asked; Image is the fallback.
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }) } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    return img
  } finally { URL.revokeObjectURL(url) }
}

/** File → { mediaType: 'image/jpeg', data: base64, preview: dataURL }. */
export async function shrinkPhoto(file, { max = 768, quality = 0.8 } = {}) {
  const img = await decode(await readWhole(file))
  const { w, h } = fitWithin(img.width, img.height, max)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d').drawImage(img, 0, 0, w, h)
  if (typeof img.close === 'function') img.close()
  const url = canvas.toDataURL('image/jpeg', quality)
  return { mediaType: 'image/jpeg', data: dataOf(url), preview: url }
}
