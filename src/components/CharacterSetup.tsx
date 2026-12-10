import { useEffect } from 'react'
import { preloadBodies } from '../game/bodies'
import type { SoundManager } from '../game/SoundManager'
import type { CharacterLook, FaceAsset } from '../game/types'
import { SCENES } from '../game/scenes'
import { GameCanvas } from './GameCanvas'
import { RewardedUnlocks } from './RewardedUnlocks'
import { SoundControl } from './SoundControl'

interface Props {
  face: FaceAsset
  /** Tüm kafa kesimi var mı (yoksa "Saçıyla kes" seçeneği gösterilmez) */
  canHeadCut: boolean
  look: CharacterLook
  sound: SoundManager
  reducedMotion: boolean
  onLook: (l: CharacterLook) => void
  onPlay: () => void
  onNewPhoto: () => void
}

// Seçim kartlarının renkleri (ortamın arka planını andırır)
const CARD_COLORS: Record<CharacterLook['scene'], [string, string]> = {
  office: ['#CBD8E4', '#B98A57'], ring: ['#8C83C9', '#E6DFCF'], kitchen: ['#F4F0E8', '#7FB59E'],
  school: ['#7FB08F', '#F2E6CC'], beach: ['#8FD3F5', '#F3D7A0'], home: ['#EBDCC6', '#C9707C'],
}

export function CharacterSetup({ face, canHeadCut, look, sound, reducedMotion, onLook, onPlay, onNewPhoto }: Props) {
  useEffect(() => { preloadBodies(look.body) }, [look.body])
  return (
    <main className="screen">
      <div className="topbar">
        <button className="btn small ghost" onClick={onNewPhoto}>← Fotoğrafı değiştir</button>
        <h2>Ortamını Seç</h2>
        <SoundControl sound={sound} />
      </div>
      <div className="setup-layout">
        <div className="preview-stage">
          <GameCanvas face={face} look={look} mode="preview" sound={sound} reducedMotion={reducedMotion}
            label="Karakterinin seçilen ortamdaki önizlemesi — dokununca deneme vuruşu yapılır" />
        </div>
        <div style={{ display: 'grid', gap: 14 }}>
          <div className="panel">
            <h3>Ortam</h3>
            <div className="scenes" role="group" aria-label="Ortamlar">
              {SCENES.map(s => (
                <button key={s.id} className="scene-card" aria-pressed={look.scene === s.id}
                  style={{ ['--a' as string]: CARD_COLORS[s.id][0], ['--b' as string]: CARD_COLORS[s.id][1] }}
                  onClick={() => onLook({ ...look, scene: s.id, color: s.color })}>
                  <span className="emoji" aria-hidden>{s.emoji}</span>
                  <span className="name">{s.label}</span>
                  <span className="blurb">{s.blurb}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="panel">
            <h3>Gövde</h3>
            <div className="body-pick" role="group" aria-label="Gövde">
              {([['m', 'Erkek'], ['f', 'Kadın']] as const).map(([id, label]) => (
                <button key={id} className="btn small" aria-pressed={look.body === id} onClick={() => onLook({ ...look, body: id })}>{label}</button>
              ))}
            </div>
            <label className="field" style={{ marginTop: 14 }}>Tabeladaki ad <span className="muted" style={{ fontWeight: 600 }}>(isteğe bağlı)</span>
              <input type="text" value={look.name} maxLength={12} placeholder="ADI"
                onChange={e => onLook({ ...look, name: e.target.value.replace(/[^\p{L}\p{N} .-]/gu, '').toLocaleUpperCase('tr') })} />
            </label>
            {canHeadCut && (
              <label className="toggle" style={{ marginTop: 10 }}>
                <span>Saçıyla kes <span className="muted" style={{ fontWeight: 600 }}>(kapalıysa yalnızca yüz)</span></span>
                <input type="checkbox" checked={look.headCut} onChange={e => onLook({ ...look, headCut: e.target.checked })} />
              </label>
            )}
            <label className="toggle" style={{ marginTop: 10 }}>
              <span>Çizgi film filtresi <span className="muted" style={{ fontWeight: 600 }}>(yüzü karikatürleştirir)</span></span>
              <input type="checkbox" checked={look.cartoon} onChange={e => onLook({ ...look, cartoon: e.target.checked })} />
            </label>
          </div>
          <RewardedUnlocks sound={sound} />
          <button className="btn big red" onClick={onPlay}>Başla! 👊</button>
          <p className="small-print" style={{ margin: 0, textAlign: 'center' }}>İpucu: önizlemede karaktere dokun, deneme vuruşu yap.</p>
        </div>
      </div>
    </main>
  )
}
