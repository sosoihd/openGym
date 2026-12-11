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
  const img = await decode(file)
  const { w, h } = fitWithin(img.width, img.height, max)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d').drawImage(img, 0, 0, w, h)
  if (typeof img.close === 'function') img.close()
  const url = canvas.toDataURL('image/jpeg', quality)
  return { mediaType: 'image/jpeg', data: dataOf(url), preview: url }
}
