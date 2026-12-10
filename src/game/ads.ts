// Ödüllü reklam: oyuncu isterse kısa bir reklam izler, kilitli bir aracı o tur için açar.
// Üç mod (derleme sırasında VITE_ADS_MODE ile seçilir):
//   off     → reklam yok, düğmeler hiç görünmez (varsayılan; canlı site AdSense onayı gelene kadar böyle)
//   demo    → deneme sitesi: gerçek reklam yerine 5 saniyelik "deneme reklamı" ekranı (akışı denemek için)
//   adsense → Google AdSense "H5 Games Ads" (Ad Placement API, type: 'reward'). VITE_ADSENSE_CLIENT = ca-pub-…
//             VITE_ADS_TEST=on iken Google test reklamı gösterir (onay beklerken).
export type AdResult = 'viewed' | 'dismissed' | 'unavailable'
type Mode = 'off' | 'demo' | 'adsense'

const env = import.meta.env as Record<string, string | undefined>
const MODE: Mode = env.VITE_ADS_MODE === 'demo' || env.VITE_ADS_MODE === 'adsense' ? env.VITE_ADS_MODE : 'off'
const CLIENT = env.VITE_ADSENSE_CLIENT ?? ''

export const adsEnabled = MODE === 'demo' || (MODE === 'adsense' && /^ca-pub-\d+$/.test(CLIENT))

interface AdBreakOpts {
  type: 'reward'; name: string
  beforeAd?: () => void; afterAd?: () => void
  beforeReward?: (showAdFn: () => void) => void
  adDismissed?: () => void; adViewed?: () => void
  adBreakDone?: (info: { breakStatus: string }) => void
}
type W = Window & { adsbygoogle?: unknown[]; adBreak?: (o: AdBreakOpts) => void; adConfig?: (o: object) => void }

let loaded = false
function loadAdSense() {
  if (loaded) return
  loaded = true
  const w = window as W
  const s = document.createElement('script')
  s.async = true
  s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`
  s.crossOrigin = 'anonymous'
  s.dataset.adClient = CLIENT
  if (env.VITE_ADS_TEST === 'on') s.dataset.adbreakTest = 'on'
  document.head.appendChild(s)
  w.adsbygoogle = w.adsbygoogle || []
  w.adBreak = w.adConfig = (o: object) => { w.adsbygoogle!.push(o) }
  w.adConfig({ preloadAdBreaks: 'on', sound: 'on' })
}

/** Sayfa açılınca çağrılır: reklam betiği önceden yüklensin (ilk reklam hızlı gelsin) */
export function prepareAds() { if (MODE === 'adsense' && adsEnabled) loadAdSense() }

/**
 * Ödüllü reklamı göster. hooks.pause/resume: reklam boyunca oyun sesini kıs.
 * Sonuç: izlendi (ödül ver) / yarıda kapatıldı / şu an reklam yok.
 */
export function showRewarded(name: string, hooks: { pause?: () => void; resume?: () => void } = {}): Promise<AdResult> {
  if (!adsEnabled) return Promise.resolve('unavailable')
  if (MODE === 'demo') return demoAd(hooks)
  loadAdSense()
  return new Promise<AdResult>(resolve => {
    let result: AdResult = 'unavailable'
    let shown = false
    const w = window as W
    w.adBreak!({
      type: 'reward', name,
      beforeAd: () => hooks.pause?.(),
      afterAd: () => hooks.resume?.(),
      beforeReward: show => { shown = true; show() },
      adViewed: () => { result = 'viewed' },
      adDismissed: () => { result = 'dismissed' },
      adBreakDone: () => resolve(shown ? result : 'unavailable'),
    })
    // betik engellendiyse (reklam engelleyici) asılı kalmasın
    setTimeout(() => { if (!shown) resolve('unavailable') }, 8000)
  })
}

/** Deneme modu: tam ekran, 5 sn geri sayımlı sahte reklam. Süre dolmadan kapatılırsa ödül yok. */
function demoAd(hooks: { pause?: () => void; resume?: () => void }): Promise<AdResult> {
  return new Promise(resolve => {
    hooks.pause?.()
    const box = document.createElement('div')
    box.className = 'demo-ad'
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-label', 'Deneme reklamı')
    box.innerHTML = `<div class="demo-ad-card"><div class="demo-ad-tag">DENEME REKLAMI</div>
      <p>Gerçek sitede burada 15–30 saniyelik bir reklam çıkar.</p><div class="demo-ad-count" aria-live="polite">5</div>
      <button type="button" class="btn small demo-ad-close">Kapat (ödül yok)</button></div>`
    document.body.appendChild(box)
    const count = box.querySelector('.demo-ad-count')!, btn = box.querySelector('button')!
    let left = 5
    const finish = (r: AdResult) => { clearInterval(timer); box.remove(); hooks.resume?.(); resolve(r) }
    const timer = window.setInterval(() => {
      left--
      count.textContent = String(left)
      if (left <= 0) finish('viewed')
    }, 1000)
    btn.addEventListener('click', () => finish('dismissed'))
    btn.focus({ preventScroll: true })
  })
}
