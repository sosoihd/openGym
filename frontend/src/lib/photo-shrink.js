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
// of the picture is then missing (grey, or black once drawn). A whole JPEG ends with the EOI
// marker FF D9 (padding after it is allowed), so the file is read again, a little later, until
// it does. Other formats are not checked.
const isJpeg = b => b.length > 3 && b[0] === 0xff && b[1] === 0xd8
/** Whether a JPEG's bytes are all there: FF D9 at the end, give or take trailing padding. */
export function jpegComplete(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  if (!isJpeg(b)) return true
  let end = b.length
  while (end > 2 && b[end - 1] === 0x00) end--
  return b[end - 2] === 0xff && b[end - 1] === 0xd9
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
