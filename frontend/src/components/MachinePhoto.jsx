// Swap by photo (docs/dev/PHOTO_SWAP.md): the sheet that shows what the Coach saw on the photo
// and the exercises that machine does, best first. One tap picks, through the picker's own
// `onPick`, so a swap, an add or a replace goes exactly the way a typed search would.
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { t } from '../lib/i18n.js'
import { exerciseNameText } from '../lib/format.js'
import { allExercises } from '../lib/exercises.js'
import { exAvailable } from '../lib/equipment.js'
import { brandIndex } from '../lib/brand-search.js'
import { cleanObservation, photoCandidates, customDraft } from '../lib/machine-photo.js'
import { askAboutPhoto, kindLabel, TARGETS } from '../lib/machine-photo-ai.js'
import { shrinkPhoto } from '../lib/photo-shrink.js'
import { Button } from './ui.jsx'

function usageOf(S) {
  const u = {}
  ;(S.routines || []).forEach(r => (r.ex || []).forEach(e => { u[e.id] = (u[e.id] || 0) + 1 }))
  ;(S.workouts || []).forEach(w => (w.entries || []).forEach(e => { u[e.id] = (u[e.id] || 0) + 1 }))
  return u
}

const WHY = {
  movement: () => t('Movement'),
  muscle: () => t('Same muscle'),
  brand: () => t('Same brand'),
  yours: () => t('You did it before'),
}

function MachinePhoto({ file, like, onPick, onCreate, close }) {
  const S = useStore(s => s.S)
  const coachLocal = useStore(s => s.coachLocal)
  const [step, setStep] = useState('reading') // reading | asking | done | error
  const [preview, setPreview] = useState(null)
  const [obs, setObs] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let gone = false
    ;(async () => {
      try {
        const image = await shrinkPhoto(file)
        if (gone) return
        setPreview(image.preview)
        setStep('asking')
        const raw = await askAboutPhoto(coachLocal, { mediaType: image.mediaType, data: image.data }, like)
        if (gone) return
        setObs(cleanObservation(raw, { targets: new Set(TARGETS) }))
        setStep('done')
      } catch (e) {
        if (gone) return
        setError(e && e.code === 'incomplete' ? 'incomplete' : (e && e.message ? e.message : String(e)))
        setStep('error')
      }
    })()
    return () => { gone = true }
  }, [file]) // eslint-disable-line react-hooks/exhaustive-deps

  const result = obs ? photoCandidates(allExercises(S), obs, {
    like, usage: usageOf(S), brands: brandIndex(S), available: ex => exAvailable(S, ex), max: 6,
  }) : null

  const pick = ex => { close(); onPick(ex, true) }

  return <>
    <h3>{t('Photo of the machine')}</h3>
    {preview && <img src={preview} alt="" className="mp-photo" style={{ width: '100%', maxHeight: 220, objectFit: 'contain', borderRadius: 12, marginBottom: 12 }} />}
    {step !== 'done' && step !== 'error' && <p className="muted small" role="status">
      {step === 'reading' ? t('Preparing the photo…') : t('Asking the Coach what this machine is…')}
    </p>}
    {step === 'error' && <>
      <p className="small" role="alert" style={{ lineHeight: 1.5 }}>{error === 'incomplete'
        ? t('The camera had not finished saving the photo. Take it again.')
        : t('The Coach could not read this photo: {0}', error)}</p>
    </>}
    {step === 'done' && obs && <>
      {/* What the Coach saw, as it said it: the point of a test build is to check this. */}
      <div className="card small" style={{ padding: 12, marginBottom: 12, lineHeight: 1.6 }}>
        {!obs.gym
          ? t('This does not look like gym equipment.')
          : <>
              <div><b>{t('Machine')}</b>: {kindLabel(obs.kind) || t('not a listed machine')}</div>
              <div><b>{t('Equipment')}</b>: {obs.eq ? t(obs.eq) : '–'}</div>
              {obs.movement && <div><b>{t('Movement')}</b>: {obs.movement}</div>}
              {obs.target && <div><b>{t('Muscle')}</b>: {t(obs.target)}</div>}
              {(obs.brand || obs.model) && <div><b>{t('Brand')}</b>: {[obs.brand, obs.model].filter(Boolean).join(' ')}</div>}
              {obs.attachment && <div><b>{t('Attachment')}</b>: {obs.attachment}</div>}
              <div><b>{t('Confidence')}</b>: {Math.round(obs.confidence * 100)}%</div>
            </>}
      </div>
      {obs.gym && obs.confidence < 0.5 && <p className="small dim" style={{ margin: '0 0 12px', lineHeight: 1.5 }}>
        {t('Not sure. Try again from the side, with the whole machine in the frame and close enough to fill it.')}
      </p>}
      {result && result.candidates.length > 0 && <section aria-label={t('From your photo')}>
        <h4 className="sec">{t('From your photo')}</h4>
        <div className="list">
          {result.candidates.map((c, i) => <div key={c.ex.id} className={'item' + (i === 0 && result.sure ? ' on' : '')}
            role="button" tabIndex={0} onClick={() => pick(c.ex)} onKeyDown={e => { if (e.key === 'Enter') pick(c.ex) }}>
            <div className="grow">
              <div className="tt">{exerciseNameText(c.ex)}</div>
              {c.why.length > 0 && <div className="ss">{c.why.map(w => WHY[w]()).join(' · ')}</div>}
            </div>
          </div>)}
        </div>
      </section>}
      {obs.gym && <Button icon="plus" onClick={() => { close(); onCreate(customDraft(obs, like)) }} style={{ marginTop: 12 }}>
        {result && result.unknown ? t('Not in the library: create it') : t('None of these: create it')}
      </Button>}
    </>}
    <Button variant="tinted" onClick={close} style={{ marginTop: 8 }}>{step === 'done' ? t('Close') : t('Cancel')}</Button>
  </>
}

/** Opens the result sheet for a photo just taken. */
export const machinePhotoSheet = ({ file, like, onPick, onCreate }) =>
  useUI.getState().openSheet(close => <MachinePhoto file={file} like={like} onPick={onPick} onCreate={onCreate} close={close} />)
