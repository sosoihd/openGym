// Swap by photo, the call: the phone's own Coach key (Settings, Coach, "Your API key") asks its
// provider what the photographed machine is. The answer is cleaned and ranked by
// lib/machine-photo.js; nothing here decides an exercise.
//
// Phone with its own key only, for now. A server route (the instance's account) is phase 2 of
// docs/dev/PHOTO_SWAP.md.
import { KIND_IDS, KIND_BY_ID, MACHINE_KINDS } from './machine-kinds.js'
import { PHOTO_EQ } from './machine-photo.js'
import { EXDB } from './exercises-data.js'

// Kept in step with api/coach/core/identify.js VISION_PROVIDERS. Restated so the picker can
// decide whether to show the button without loading the Coach chunk.
export const PHOTO_PROVIDERS = ['anthropic', 'openai', 'gemini', 'openrouter', 'compatible']

/** Whether this phone's Coach can be asked about a photo. `coachLocal` is the store's device settings. */
export const photoReady = coachLocal => !!coachLocal && coachLocal.mode === 'byok'
  && PHOTO_PROVIDERS.includes(coachLocal.provider) && !!coachLocal.model

export const TARGETS = [...new Set(EXDB.map(e => e.tg).filter(Boolean))].sort()

const kindsForPrompt = () => MACHINE_KINDS.filter(k => KIND_IDS.includes(k.id))
  // English names: the model is asked in English whatever the app's language.
  .map(k => ({ id: k.id, name: k.id.replace(/-/g, ' '), aliases: k.aliases }))

/** Ask about one shrunk photo. Returns the raw answer; throws with a readable message. */
export async function askAboutPhoto(coachLocal, image, like) {
  const [{ identifyMachine }, { guardedFetch }, { getApiKey }] = await Promise.all([
    import('../../../api/coach/core/identify.js'),
    import('./coach-local.js'),
    import('./coach-secrets.js'),
  ])
  const key = await getApiKey()
  if (!key && coachLocal.provider !== 'compatible') throw new Error('no API key on this phone')
  return identifyMachine(guardedFetch, {
    provider: coachLocal.provider,
    model: coachLocal.model,
    baseUrl: coachLocal.baseUrl || null,
    key,
    image,
    like: like ? { n: like.n, tg: like.tg } : null,
    sets: { kinds: kindsForPrompt(), equipment: PHOTO_EQ, targets: TARGETS },
  })
}

export const kindLabel = id => (id && KIND_BY_ID[id] ? KIND_BY_ID[id].label() : '')
