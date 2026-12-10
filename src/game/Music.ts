// Arka plan müziği: Hicaz makamında, ağır ve tok bir trap ritmi. 808 bas (kayan perde), sert el çırpma + trampet,
// hızlı hi-hat (yer yer üçleme dolgular), kısa "pluck" melodi ve arkada koyu bir pad.
// Kayıt değil, Web Audio ile çalınır (lisans sorunu yok, dosya indirilmez). Notalar biraz önceden zamanlanır
// (lookahead), böylece sekme yavaşlasa da ritim kaymaz. Son saniyelerde tempo hızlanır.

const N = (m: number) => 440 * Math.pow(2, (m - 69) / 12)
const R = 0   // es (sessizlik)

// 4 ölçü × 16 onaltılık. Hicaz (Do): Do Re♭ Mi Fa Sol La♭ Si♭
const MELODY: readonly number[] = [
  79, R, R, 80, R, R, 79, R, 77, R, 76, R, R, R, 73, R,
  76, R, R, 77, R, R, 76, R, 73, R, 72, R, R, R, R, R,
  79, R, R, 80, R, R, 82, R, 80, R, 79, R, 77, R, 76, R,
  77, R, 76, R, 73, R, R, R, 72, R, R, R, R, R, 71, R,
]
// 808 kökleri (ölçü başına) ve pad akorları: Do | Re♭ | Do | Si♭m
const ROOT: readonly number[] = [36, 37, 36, 34]
const PAD: readonly (readonly number[])[] = [[60, 64, 67], [61, 65, 68], [60, 64, 67], [58, 61, 65]]
// 808 vuruşları (onaltılık sırası); her ölçüde biraz farklı
const KICKS: readonly (readonly number[])[] = [[0, 7, 10], [0, 3, 10, 14], [0, 7, 10, 11], [0, 6, 10, 13]]

export class Music {
  private ctx: AudioContext | null = null
  private out: GainNode | null = null
  private noise: AudioBuffer | null = null
  private timer = 0
  private step = 0
  private nextAt = 0
  private loop = 0
  /** Tempo çarpanı (1 = 140 vuruş/dk) */
  tempo = 1

  get playing() { return this.timer !== 0 }

  /** dest: ana ses düğümü (ses seviyesi ve sessize alma oradan geçer) */
  start(ctx: AudioContext, dest: AudioNode) {
    if (this.timer) return
    this.ctx = ctx
    this.out = ctx.createGain()
    this.out.gain.setValueAtTime(0.0001, ctx.currentTime)
    this.out.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + 0.8)
    this.out.connect(dest)
    if (!this.noise) {
      const buf = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate), d = buf.getChannelData(0)
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      this.noise = buf
    }
    this.step = 0; this.loop = 0; this.tempo = 1
    this.nextAt = ctx.currentTime + 0.08
    this.timer = window.setInterval(() => this.schedule(), 40)
    this.schedule()
  }

  /** Yumuşakça kapat */
  stop() {
    if (!this.timer) return
    window.clearInterval(this.timer); this.timer = 0
    const ctx = this.ctx, out = this.out
    if (ctx && out) {
      out.gain.cancelScheduledValues(ctx.currentTime)
      out.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15)
      setTimeout(() => out.disconnect(), 900)
    }
    this.out = null
  }

  private get sixteenth() { return 60 / (140 * this.tempo) / 4 }

  private schedule() {
    const ctx = this.ctx
    if (!ctx || !this.out) return
    while (this.nextAt < ctx.currentTime + 0.25) {
      this.playStep(this.step, this.nextAt)
      this.nextAt += this.sixteenth
      this.step = (this.step + 1) % MELODY.length
      if (this.step === 0) this.loop++
    }
  }

  private playStep(i: number, t: number) {
    const bar = Math.floor(i / 16), pos = i % 16, s = this.sixteenth
    // giriş: ilk turda melodi yok, yalnızca ritim ve bas; her 4. turda melodi dinlenir (tekrar bıktırmasın)
    const melodyOn = this.loop > 0 && this.loop % 4 !== 3
    // pad: ölçü başında uzun, koyu akor
    if (pos === 0) for (const m of PAD[bar]) this.pad(N(m), t, s * 15)
    // 808
    if (KICKS[bar].includes(pos)) {
      const next = KICKS[bar].find(p => p > pos) ?? 16
      const glide = bar === 3 && pos === 13 ? ROOT[0] : null   // son ölçünün sonunda köke kayar
      this.bass808(N(ROOT[bar]), glide ? N(glide) : null, t, (next - pos) * s)
    }
    // el çırpma + trampet: 3. vuruş (ağır yarım tempo hissi)
    if (pos === 8) this.clap(t)
    if (bar === 3 && pos === 15) this.clap(t, 0.5)
    // hi-hat: sekizlikler, arada onaltılık; 2. ve 4. ölçünün sonunda üçleme dolgu
    if ((bar === 1 || bar === 3) && pos >= 12) {
      if (pos % 2 === 0) for (let k = 0; k < 3; k++) this.hat(t + (k * s * 2) / 3, 0.035 + k * 0.01)
    } else if (pos % 2 === 0 || (pos % 4 === 3 && this.loop % 2 === 1)) {
      this.hat(t, pos % 4 === 0 ? 0.05 : 0.03)
    }
    if (pos === 6 && bar % 2 === 0) this.hat(t, 0.035, true)
    // melodi
    const m = MELODY[i]
    if (m && melodyOn) this.pluck(N(m + (this.loop % 2 === 0 ? 0 : -12)), t, s * 2.6)
  }

  private env(t: number, attack: number, dur: number, peak: number) {
    const g = this.ctx!.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.exponentialRampToValueAtTime(peak, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    g.connect(this.out!)
    return g
  }

  /** 808: sinüs, vuruş anında perdesi yukarıdan iner; isteğe bağlı kayma (glide) ile */
  private bass808(f: number, glideTo: number | null, t: number, dur: number) {
    const ctx = this.ctx!, o = ctx.createOscillator(), sh = ctx.createWaveShaper()
    o.type = 'sine'
    o.frequency.setValueAtTime(f * 2.2, t)
    o.frequency.exponentialRampToValueAtTime(f, t + 0.05)
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t + dur * 0.9)
    // hafif doygunluk: telefon hoparlöründe de duyulsun
    const curve = new Float32Array(256)
    for (let k = 0; k < 256; k++) { const x = k / 128 - 1; curve[k] = Math.tanh(x * 2.2) }
    sh.curve = curve
    o.connect(sh).connect(this.env(t, 0.005, Math.min(1.1, dur + 0.15), 0.85))
    o.start(t); o.stop(t + dur + 0.25)
  }

  private clap(t: number, peak = 0.32) {
    const ctx = this.ctx!
    // el çırpma: üç kısa gürültü patlaması üst üste
    for (const d of [0, 0.011, 0.023]) {
      const src = ctx.createBufferSource(), bp = ctx.createBiquadFilter()
      src.buffer = this.noise; bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 1.2
      src.connect(bp).connect(this.env(t + d, 0.002, d === 0.023 ? 0.2 : 0.03, peak))
      src.start(t + d, Math.random() * 0.2); src.stop(t + d + 0.25)
    }
    // trampet gövdesi
    const o = ctx.createOscillator(); o.type = 'triangle'
    o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(160, t + 0.08)
    o.connect(this.env(t, 0.002, 0.1, peak * 0.5)); o.start(t); o.stop(t + 0.12)
  }

  private hat(t: number, peak: number, open = false) {
    const ctx = this.ctx!, s = ctx.createBufferSource(), hp = ctx.createBiquadFilter()
    s.buffer = this.noise; hp.type = 'highpass'; hp.frequency.value = 8000
    s.connect(hp).connect(this.env(t, 0.001, open ? 0.22 : 0.035, peak))
    s.start(t, Math.random() * 0.3); s.stop(t + (open ? 0.25 : 0.05))
  }

  /** Kısa, tınlayan melodi sesi (iki osilatör, hızlı sönüm) */
  private pluck(f: number, t: number, dur: number) {
    const ctx = this.ctx!, lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.setValueAtTime(4200, t); lp.frequency.exponentialRampToValueAtTime(700, t + dur)
    lp.connect(this.env(t, 0.004, dur, 0.16))
    for (const [type, mul, det] of [['square', 1, -6], ['triangle', 2, 4]] as const) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f * mul; o.detune.value = det
      const g = ctx.createGain(); g.gain.value = type === 'square' ? 0.5 : 0.35
      o.connect(g).connect(lp); o.start(t); o.stop(t + dur + 0.05)
    }
  }

  /** Arkada koyu, yavaş açılan akor */
  private pad(f: number, t: number, dur: number) {
    const ctx = this.ctx!, lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'; lp.frequency.value = 900; lp.Q.value = 0.3
    const g = ctx.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(0.035, t + dur * 0.3)
    g.gain.linearRampToValueAtTime(0.0001, t + dur)
    lp.connect(g).connect(this.out!)
    for (const det of [-9, 9]) {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det
      o.connect(lp); o.start(t); o.stop(t + dur + 0.05)
    }
  }
}
