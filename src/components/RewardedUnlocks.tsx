import { useState } from 'react'
import { adsEnabled, showRewarded } from '../game/ads'
import { isRoundUnlocked, lockedTools, unlockForRound } from '../game/progress'
import type { SoundManager } from '../game/SoundManager'

/**
 * Ödüllü reklam paneli: puanla henüz açılmamış araçları listeler; oyuncu isterse kısa bir reklam izleyip
 * aracı yalnızca sıradaki tur için açar. Reklam kapalıysa (VITE_ADS_MODE=off) hiç görünmez.
 */
export function RewardedUnlocks({ sound }: { sound: SoundManager }) {
  const [, force] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const tools = lockedTools()
  if (!adsEnabled || !tools.length) return null

  const watch = async (id: string) => {
    const t = tools.find(x => x.id === id)!
    setBusy(id); setNote('')
    const r = await showRewarded(`arac_${id}`, { pause: () => sound.pauseForAd(), resume: () => sound.resumeAfterAd() })
    setBusy(null)
    if (r === 'viewed') { unlockForRound(t); sound.play('cash'); setNote(`${t.emoji} ${t.label} bu tur için açıldı!`) }
    else if (r === 'dismissed') setNote('Reklam yarıda kapandı, araç açılmadı.')
    else setNote('Şu an gösterilecek reklam yok. Biraz sonra tekrar dene.')
    force(n => n + 1)
  }

  return (
    <div className="panel rewarded">
      <h3>📺 Reklam izle, bu tur aç</h3>
      <p className="muted small" style={{ margin: '0 0 10px' }}>Kilitli aracı kısa bir reklam izleyerek sıradaki tur için açabilirsin.</p>
      <div className="rewarded-list">
        {tools.map(t => {
          const open = isRoundUnlocked(t)
          return (
            <button key={t.id} className="btn small cream" disabled={open || busy !== null} onClick={() => void watch(t.id)}
              aria-label={open ? `${t.label} bu tur açık` : `${t.label}: reklam izleyip bu tur aç`}>
              <span aria-hidden>{t.emoji}</span> {t.short} {open ? '✅' : busy === t.id ? '…' : '▶'}
            </button>
          )
        })}
      </div>
      {note && <p className="small-print" role="status" style={{ margin: '8px 0 0' }}>{note}</p>}
    </div>
  )
}
