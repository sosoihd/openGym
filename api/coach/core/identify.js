/* Swap by photo: "what machine is this?", one picture, one answer (docs/dev/PHOTO_SWAP.md).
 *
 * Not a pipeline job. The answer is a handful of words from closed sets, checked again on the
 * phone (frontend/src/lib/machine-photo.js cleanObservation), so there is no repair round, no
 * plan, no payload. The picture is sent and forgotten: nothing here writes it anywhere.
 *
 * Shared like the rest of core/: the phone calls it with its own key today; a server route can
 * call it with the instance's account later. The closed sets are passed in (the catalogue lives
 * in the frontend, which this file must not import).
 */
import { HTTP_PROVIDERS, baseUrlFor, extraHeadersFor } from './providers.js';
import { endpointUrl } from './adapters/http.js';
import { extractJSON } from './parse.js';

export const IDENTIFY_TIMEOUT_MS = 45000;
const MAX_TOKENS = 600;
// The providers whose request shape is known here. MiniMax has no image input on this endpoint.
export const VISION_PROVIDERS = ['anthropic', 'openai', 'gemini', 'openrouter', 'compatible'];

/** The instructions: what to look at, and the only words the answer may use. */
export function identifySystem({ kinds = [], equipment = [], targets = [] } = {}) {
  const kindLines = kinds.map(k => `- ${k.id}: ${[k.name, ...(k.aliases || [])].filter(Boolean).join(', ')}`).join('\n');
  return [
    'You identify gym equipment from one photo, for a workout tracker.',
    'Look only at the equipment. Ignore any person in the picture and never describe them.',
    'If several machines show, identify the one in the foreground, nearest the camera and most in frame.',
    'Use every clue on it: the pictogram sticker that shows the exercise, the pads (shoulder, back, thigh, shin), the seat or the standing platform, where the weight loads, the handles.',
    'Read brand and model only from text printed on the machine. If none is legible, use null: never guess a brand from the shape.',
    '',
    'Answer with one JSON object and nothing else:',
    '{"gym": bool, "kind": string|null, "eq": string|null, "brand": string|null, "model": string|null, "attachment": string|null, "movement": string|null, "target": string|null, "confidence": number}',
    '',
    '- gym: false when the photo shows no gym equipment.',
    '- kind: the machine, one id from this list, or null for a cable station, free weights or anything not listed:',
    kindLines,
    `- eq: one of: ${equipment.join(', ')}.`,
    '- attachment: for a cable station, what is clipped on (rope, straight bar, v-bar, single handle, ankle strap), else null.',
    '- movement: the exercise this machine is set up for, as a short English phrase like "seated leg curl" or "triceps pushdown".',
    `- target: the main muscle, one of: ${targets.join(', ')}.`,
    '- confidence: 0 to 1, how sure you are of kind and movement.',
  ].join('\n');
}

const userText = like => (like && like.n
  ? `The plan wanted "${like.n}"${like.tg ? ` (target: ${like.tg})` : ''}, but that machine is taken. What is this machine?`
  : 'What is this machine?');

/** The request for one provider: { url, init }. `image` is { mediaType, data } with base64 data. */
export function identifyRequest({ provider, model, baseUrl, headers: extra, key, image, like, sets }) {
  if (!VISION_PROVIDERS.includes(provider)) throw new Error('this Coach provider cannot read photos');
  if (!HTTP_PROVIDERS[provider]) throw new Error('unknown provider');
  const cfg = { providerOptions: { [provider]: { ...(baseUrl ? { baseUrl } : {}), ...(extra ? { headers: extra } : {}) } } };
  const base = baseUrlFor(provider, cfg);
  if (!base) throw new Error('no address set for this provider');
  const system = identifySystem(sets);
  const text = userText(like);
  const json = { 'content-type': 'application/json', ...extraHeadersFor(provider, cfg) };
  let url, body, auth;
  if (provider === 'anthropic') {
    url = base + '/v1/messages';
    auth = { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' };
    body = {
      model, max_tokens: MAX_TOKENS, system,
      messages: [{ role: 'user', content: [
        { type: 'image', source: { type: 'base64', media_type: image.mediaType, data: image.data } },
        { type: 'text', text },
      ] }],
    };
  } else if (provider === 'gemini') {
    url = base + `/v1beta/models/${encodeURIComponent(model)}:generateContent`;
    auth = { 'x-goog-api-key': key };
    body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ inline_data: { mime_type: image.mediaType, data: image.data } }, { text }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: MAX_TOKENS },
    };
  } else {
    // OpenAI and every OpenAI-compatible endpoint (OpenRouter, Ollama, LM Studio...).
    url = endpointUrl(base, '/v1/chat/completions');
    auth = key ? { authorization: 'Bearer ' + key } : {};
    if (provider === 'openrouter') auth = { ...auth, 'http-referer': 'https://opengym.ch', 'x-title': 'openGym' };
    body = {
      model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: [
          { type: 'text', text },
          { type: 'image_url', image_url: { url: `data:${image.mediaType};base64,${image.data}` } },
        ] },
      ],
      // Newer OpenAI models refuse max_tokens; older and local ones ignore the other name.
      ...(provider === 'openai' ? { max_completion_tokens: MAX_TOKENS } : { max_tokens: MAX_TOKENS }),
    };
  }
  return { url, init: { method: 'POST', headers: { ...json, ...auth }, body: JSON.stringify(body) } };
}

/** The text of a provider's answer, or throws with the provider's own message. */
export function identifyText(provider, status, data) {
  const msg = data && data.error && (data.error.message || data.error);
  if (status < 200 || status >= 300) throw new Error(`${status} ${typeof msg === 'string' ? msg : 'the provider refused the photo'}`);
  if (provider === 'anthropic') return (data.content || []).filter(b => b && b.type === 'text').map(b => b.text).join('');
  if (provider === 'gemini') {
    const cand = (data.candidates || [])[0];
    return ((cand && cand.content && cand.content.parts) || []).filter(p => !p.thought).map(p => p.text || '').join('');
  }
  const m = data.choices && data.choices[0] && data.choices[0].message;
  const c = m && m.content;
  return Array.isArray(c) ? c.map(p => (p && p.text) || '').join('') : (c || '');
}

/**
 * Ask. `fetchFn` is the transport (the phone's native fetch, or node's). Returns the raw answer
 * object, unchecked: the caller cleans it against the closed sets.
 */
export async function identifyMachine(fetchFn, opts) {
  const { url, init } = identifyRequest(opts);
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), opts.timeoutMs || IDENTIFY_TIMEOUT_MS) : null;
  try {
    const res = await fetchFn(url, { ...init, ...(ctl ? { signal: ctl.signal } : {}) });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    const text = identifyText(opts.provider, res.status, data || {});
    const parsed = extractJSON(text);
    if (parsed.error) throw new Error(parsed.error);
    if (!parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) throw new Error('the answer was not readable');
    return parsed.value;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
