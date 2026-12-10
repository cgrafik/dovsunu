// Merkezi animasyon denetimi: araç efektleri, karakter tepkileri, ifadeler, parçacıklar, yazılar, balonlar.
// • Her araç bir "efekt" başlatır (tokat eli, yaylı eldiven, uçan terlik, pasta…); çarpma anında tepki (ses + poz itkisi + ifade + yazı).
// • İfadeler öncelikli: daha önemli tepki (nakavt) varken önemsiz olan onu bozmaz.
// • Sınırlar: en çok MAX_PARTICLES parçacık, MAX_EFFECTS efekt, 6 yazı — çok hızlı basılsa da sistem bozulmaz.
import type { CharacterRenderer } from './CharacterRenderer'
import { FACE_H, FACE_W } from './CharacterRenderer'
import type { SoundId } from './SoundManager'
import { clamp, easeInCubic, easeOutBack, easeOutCubic, lerp, pick, pickIndexAvoiding, rand } from './math'
import { sceneById } from './scenes'
import type { DamageKind } from './damage'
import type { Expression, SceneId, ToolId, Vec } from './types'

const MAX_PARTICLES = 500
const MAX_EFFECTS = 14

export interface AnimHooks {
  sound: (id: SoundId, k?: number) => void
  shake: (amount: number) => void
  /** Vuruş anı: kısa donma, kamera tepmesi, telefon titreşimi (power ≈ 1 tokat) */
  hit?: (at: Vec, power: number) => void
  /** Sahneyi coştur (0..1): kalabalık, saat, tablo… */
  excite: (amount: number) => void
}

type PShape = 'dot' | 'foam' | 'cream' | 'drop' | 'confetti' | 'spark' | 'stream' | 'bill' | 'flame' | 'smoke'
interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number; size: number
  color: string; gravity: number; drag: number; shape: PShape; rot: number; vr: number
  /** Banknot: kalan ömür bu değerin altına inince tutuşur, yanarak kısalır ve küle döner */
  burnAt?: number
}

interface Effect { t: number; dur: number; update(dt: number): void; draw(ctx: CanvasRenderingContext2D): void }

interface Decal {
  kind: 'cream' | 'wet' | 'hand' | 'bump' | 'stamp' | 'confetti' | 'tape'
  t: number; life: number
  blobs: { x: number; y: number; r: number; drip: number; speed: number }[]
  /** el izi / şişlik: kafa yerel konum + açı */
  x?: number; y?: number; rot?: number
}
interface PopText { text: string; x: number; y: number; t: number; life: number; color: string; rot: number; size: number }
interface Floater { text: string; x: number; y: number; t: number; life: number; color: string }
interface Bubble { text: string; t: number; life: number }

const FONT_DISPLAY = '"Bungee", system-ui, sans-serif'
const FONT_BODY = '"Nunito Variable", "Nunito", system-ui, sans-serif'

/** Ağlarken söyledikleri */
const CRYING = ['Annemee söyleyeceğim!', 'Ağlamıyorum, gözüme bir şey kaçtı!', 'Bunu unutmayacağım!', 'Hıçk... yeter ama!', 'Çok ayıp, çok!', 'Herkes gördü mü?!', 'Mendil var mı?', 'Bir daha oynamıyorum!', 'Burnum aktı!', 'Gidip şikâyet edeceğim!']

const BUBBLES: Record<ToolId, readonly string[]> = {
  slap: ['Bu tokat faturalı mı?', 'Kulağım çınlıyor!', 'Yanağıma iz çıkacak!', 'Biraz yavaş, dur!', 'Ayyy!', 'Yanağım!', 'Bu neydi?!', 'Şaka mı bu?!', 'Diğer yanağımı da mı çevireyim?', 'Elin ağırmış!', 'Annemi arıyorum!', 'Yanağım pancar oldu!', 'Bunu sakın paylaşma!', 'Avukatımla konuşun!', 'Beş parmak saydım!', 'Ses yankı yaptı!'],
  punch: ['Burnum yerinde mi?', 'Dişçi randevusu lazım!', 'Bu kadar hırs nereden?', 'Kum torbası mıyım ben?!', 'Yıldızları gördüm!', 'Ufff!', 'Bu yumruk muydu?', 'Hakem!', 'Dişlerim yerinde mi?', 'Gong çalsın artık!', 'Sağ kroşe mi o?!', 'Antrenörüm nerede?', 'Dur, bağcığın çözülmüş!', 'Ring dönüyor mu?', 'Kemerimi geri ver!'],
  slipper: ['Terliğin tekini bul önce!', 'Bu terliği nereden buldun?!', 'Kapı arkasında mı saklıyordun?!', 'Anne?!', 'Terlik mi uçtu?!', 'Kaçamadım!', 'Uslu duracağım!', 'Terlik güdümlü mü?!', 'Bu terliği tanıyorum!', 'Odamı toplarım, söz!', 'Plastik ama acıtıyor!', 'Kaç numara bu?!', 'Annemin tekniği bu!'],
  bat: ['Top değilim ben!', 'Home run mı yaptın?!', 'Kafamda yumru çıktı!', 'Ayyy!', 'Kafam!', 'Yine mi?!', 'Beyzbol sezonu mu açıldı?', 'Tok diye ses geldi!', 'Bu sopa oyuncak mı gerçekten?!', 'Tamam, uyandım!', 'Strike bir!', 'Amerikan filmi mi bu?!'],
  pie: ['Kremayı yalasam mı?', 'Yaş pasta mı kuru pasta mı?!', 'Vişneli olsaydı bari!', 'Kremalı mı bu?!', 'Gözüm!', 'Diyetteyim!', 'Çilekli mi?', 'Şekeri az olmuş!', 'Pastanın kalanı nerede?', 'Doğum günüm değil ki!', 'Kalorisini kim yakacak?!', 'Burnuma krema kaçtı!', 'Tarifini alabilir miyim?'],
  water: ['Su bitti mi artık?', 'Havlu getirin!', 'Bu su soğuk mu sıcak mı?!', 'Islandım!', 'Hayır, saçım!', 'Soğuuk!', 'Yağmur mu yağıyor?', 'Fönüm bozuldu!', 'Su faturasını sen öde!', 'Duş almıştım zaten!', 'Telefonum su geçirmez mi?!', 'Gözüme kaçtı!'],
  dizzy: ['Neredeyim?', 'Yıldızlar...', 'Bugün günlerden ne?', 'Tavuk mu konuştu?', 'Gıdaak!', 'Tavuk bana mı vurdu?!', 'Kümese mi döndük?', 'Lastik ama iz bıraktı!', 'Yumurtası da var mı?'],
  tickle: ['Ayağıma dokunma, hahaha!', 'Tüy yasaklanmalı!', 'Hahaha dur!', 'Gıdıklanıyorum!', 'Yapmaa!', 'Hihihi!', 'Orası olmaz!', 'Hahaha, tamam tamam!', 'Nefes alamıyorum!', 'Kuş tüyü haksızlık!', 'Hahaha yeter!'],
  shock: ['Saçlarım!', 'Fişi çekin!', 'Bzzt bzzt!', 'Elektrik faturasını merak ettim!', 'Telefonum şarj oldu!', 'Wi-Fi şifresi aklıma geldi!', 'Ampul gibi yandım!', 'Sigorta attı mı?!', 'Rezistans mıyım ben?!', 'Saçlarım fön çekti!', 'Elektrik şirketine şikâyet!', '220 volt sevgi!'],
  loan: ['Benim imzam yok!', 'Ne kredisi?!', 'Faizi ne kadar?!', 'Paralarım yanıyor!', 'Kefilim kim?!', 'Taksit sayısı kaç?!', 'Ben sadece bakıyordum!', 'Faiz mi fasulye mi?!'],
  salon: ['Saçlarım!', 'Bu renk bana gitmez!', 'Punkçı mı oldum?!', 'Berberim görse ağlar!', 'Bu modeli kim istedi?!'],
  tape: ['Mmmf!', 'Hmmf mmf!', 'Mmm-mmm!', 'Mmmf mmmf mmf!'],
  spider: ['ÖRÜMCEEEK!', 'Al şunu üstümden!', 'Plastik mi o?!', 'Anneee!', 'Sekiz bacak! Sekiz!', 'Ben örümcekten korkmam… AAAA!'],
  confetti: ['Sürpriz parti mi?!', 'Doğum günüm değil ki!', 'Ağzıma konfeti kaçtı!', 'Yaşasın… galiba?', 'Pasta da var mı?'],
  flour: ['Hapşuu!', 'Börek mi yapacaksın?!', 'Hayalet gibi oldum!', 'Una bulandım!', 'Kek mi olacağım şimdi?!'],
  pillow: ['Yastık savaşı mı?!', 'Tüyler her yerde!', 'Uykum geldi…', 'Bu yastık benim!', 'Pijama partisi mi bu?'],
  fish: ['Balık mı bu?!', 'Kokusu sinmiştir şimdi!', 'Taze mi en azından?', 'Hamsi mi istavrit mi?!', 'Yüzüm ıslandı, pullar her yerde!', 'Denizden mi geldin?!'],
  goldslipper: ['Altın terlik mi?!', 'Bu terlik kaç ayar?!', 'Lüks dayak bu!', 'Bari terliği bana ver!', 'Kuyumcudan mı aldın?!'],
}
/** Ortamdaki rolüne göre vuruş tepkileri (ofiste müdür gibi konuşur…) */
const ROLE_LINES: Record<SceneId, readonly string[]> = {
  office: ['İş yerinde bu enerjiyi harcasan keşke!', 'Bu performansla zam yok!', 'Raporun hâlâ gelmedi!', 'Seni İK\'ya şikâyet ediyorum!', 'Bu toplantı bir e-posta olabilirdi!', 'Hedefleri tutturamadın ama vuruşu tutturdun!', 'Mesai bitmeden git şuradan!', 'Yıllık izinden düşüyorum bunu!'],
  ring: ['Hakem, faul!', 'Bu mu meşhur sağ direk?', 'Antrenörüm seni duymasın!', 'Kemer yine benim!', 'Gardını indir de görelim!', 'Rövanş istiyorum!', 'Ring dönüyor mu, ben mi?'],
  kitchen: ['Mutfağımdan çık!', 'Sos yandı senin yüzünden!', 'Bu yemeği kim tuzladı?!', 'Şefe el kalkar mı?!', 'Mutfakta tek şef olur!', 'Siparişler bekliyor!', 'Önlüğüm lekelendi!'],
  school: ['Öğretmenime söyleyeceğim!', 'Ödevimi köpek yedi zaten!', 'Teneffüste görüşürüz!', 'Müdüre gidiyorum!', 'Karnemi düşürecekler!', 'Bu sınavda çıkacak mı?', 'Velini çağıracağım!'],
  beach: ['Tatilimi mahvettin!', 'Güneş kremimi yeni sürmüştüm!', 'Şezlongum gitti!', 'Kumdan kalemi yıktın!', 'Denize girecektim!', 'Bronzlaşmam yarım kaldı!', 'Dondurmam eridi!'],
  home: ['Kumanda nerede?!', 'Dizim kaçıyor!', 'Annem çay demledi, git!', 'Kanepe benim!', 'Misafir gelecek, rezil ettin!', 'Pijamamla dövülmem!', 'Uykum vardı!'],
}
/** Karşılık: karakter oyuncuya laf yetiştirir */
const RETORTS = ['Bekle, sıra bana da gelecek!', 'Rövanşta görüşürüz!', 'Bu oyunda konuşarak anlaşma yok mu?!', 'Senin sinirin şaka mı?', 'Ben de bu oyunu yükleyip intikamımı alacağım!', 'Sıra bende, bekle sen!', 'Bunu unutmayacağım!', 'Senin fotoğrafını ben de yüklerim!', 'Bunun hesabını vereceksin!', 'Rövanş istiyorum!'] as const
/** Kadın karaktere özel tepkiler (yalnızca hafif şakalar ona yapılabilir) */
const FEMALE: Partial<Record<ToolId, readonly string[]>> = {
  pie: ['Makyajım bozulmadı di mi?', 'Fondötenim gitti!', 'Kirpiklerime krema kaçtı!', 'Bu pasta glütensiz mi bari?', 'Saçımı yeni yaptırmıştım!'],
  salon: ['Bu kadar da olmaz ama!', 'Ben bu rengi istemedim!', 'Kuaförüm görse bayılır!', 'Fönüm mahvoldu!', 'Saç bakımım üç saat sürdü!'],
  spider: ['Örümcek! Saçıma girmesin!', 'Ojem bozulacak, uzak dur!'],
  confetti: ['Fotoğraf çekin, çok tatlı oldum!', 'Bu konfeti kıyafetime yakıştı!'],
  flour: ['Pudram bu kadar beyaz değildi!', 'Makyajım un oldu!'],
  pillow: ['Yastık savaşı! Hihi!', 'Saçım dağıldı ama!', 'Pijama partisine bayılırım!'],
  water: ['Fönüm!', 'Rimelim aktı mı?!', 'Saçlarım kabardı şimdi!', 'Kuaförden yeni çıktım!', 'İyi ki makyajım su geçirmez!'],
  tickle: ['Hihihi dur!', 'Tırnaklarımı yeni yaptırdım, dikkat!', 'Hahaha yapma!', 'Ben gıdıklanmam… hihihi!'],
  loan: ['Kartımın limiti zaten dolu!', 'Tırnak randevum iptal mi şimdi?!', 'Alışverişe gidecektim!', 'Çantamı satmam, haberin olsun!'],
}
const FEMALE_ANY = ['Makyajım bozulmadı di mi?', 'Tırnaklarımı yeni yaptırdım!', 'Saçıma dokunma!', 'Rujum dağıldı mı?', 'Kirpiklerim yerinde mi?', 'Bu kombin bir daha giyilmez!'] as const
/** Ara sıra karakter yalvarır (her araçtan sonra) */
const BEGGING = ['Yapma!', 'Yeter!', 'Tamam tamam!', 'Pes ediyorum!', 'Aman, dur!', 'Mola! Mola!', 'Özür dilerim!', 'Tamam, haklısın!', 'Barışalım mı?', 'Bir nefes alayım!', 'Beyaz bayrak!', 'Çay molası verelim!', 'Sulh olalım!'] as const
const TEXTS: Record<ToolId, readonly string[]> = {
  slap: ['ŞAAP!', 'ŞLAK!', 'TOKAT!', 'ŞAK!', 'ŞAPP!', 'ŞRAK!'],
  punch: ['POW!', 'GÜM!', 'DAN!', 'KÜT!', 'BAM!', 'DÜMM!'],
  slipper: ['TAK!', 'PAT!', 'ŞAPP!', 'TIK!', 'LAPP!'],
  bat: ['TOK!', 'BONK!', 'DONK!', 'KÜT!', 'HOME RUN!', 'TAK!'],
  pie: ['ŞLAP!', 'ŞAP!', 'PLOF!', 'VIJJ!'],
  water: ['FIŞŞ!', 'ŞIPP!', 'VIZZ!', 'ŞIRRR!'],
  dizzy: ['ZONK!', 'GAKK!', 'BIDIK!', 'GIDAK!'],
  tickle: ['KIKIR!', 'HİHİ!', 'GIDI GIDI!'],
  shock: ['BZZZT!', 'ZIRRT!', 'VIZZT!'],
  loan: ['ONAYLANDI!', 'DAMGA!', 'ÇAT!'],
  salon: ['FÖÖN!', 'FISS!', 'TADAA!'],
  tape: ['CIRT!', 'YAPIŞ!', 'ŞLAP!'],
  spider: ['AAAA!', 'İİİİ!', 'KAÇ!'],
  confetti: ['PATT!', 'SÜRPRİZ!', 'YAŞASIN!'],
  flour: ['PUFF!', 'POF!', 'HAPŞUU!'],
  pillow: ['PUF!', 'FLOF!', 'POF!', 'FUMP!'],
  fish: ['ŞAPIRT!', 'VIŞŞ!', 'ŞLAPP!'],
  goldslipper: ['ALTIN!', 'TIRIN!', 'ŞAKK!'],
}
/** Kombo büyüdükçe vuruş yazısının yerine (ara sıra) çıkan coşku sözleri */
const HYPE: readonly [number, readonly string[]][] = [
  [30, ['DURDURULAMAZ!', 'EFSANE!', 'İNSAF!', 'TARİHİ AN!']],
  [20, ['MÜTHİŞ!', 'ŞOV ZAMANI!', 'YAĞMUR GİBİ!', 'DEVAM!']],
  [10, ['SÜPER!', 'HARİKA!', 'SERİ!', 'ŞAHANE!']],
]
const TEXT_COLORS: Record<ToolId, string> = {
  slap: '#FF8FB1', punch: '#FF4B3E', slipper: '#5BC0EB', bat: '#E8B36B', pie: '#FFB3C7', water: '#7FD3FF', dizzy: '#FFE066', tickle: '#FF9F43', shock: '#FFF06B', loan: '#7BE495', salon: '#FF8FD0', tape: '#D9D9D9', spider: '#E0D7FF', confetti: '#FF7AC8', flour: '#FFFFFF', pillow: '#F4F0FF', fish: '#7FD3FF', goldslipper: '#FFD54A',
}
const CONFETTI = ['#FFC93C', '#FF4B3E', '#5BC0EB', '#7BE495', '#FFFFFF', '#B98CFF']

export class AnimationManager {
  private particles: Particle[] = []
  private effects: Effect[] = []
  private decals: Decal[] = []
  private texts: PopText[] = []
  private floaters: Floater[] = []
  private bubble: Bubble | null = null
  private banner: { text: string; t: number; life: number } | null = null
  private stars: { t: number; life: number } | null = null
  private later: { at: number; fn: () => void }[] = []
  private now = 0
  /** O anki kombo (GameEngine her vuruştan önce yazar): vuruş yazısı kombo büyüdükçe büyür */
  combo = 0
  private exprUntil = 0
  private exprPrio = 0
  private lastLine = -1
  private lastBubble = new Map<ToolId, number>()
  /** Ekranda görünen dünya genişliği (telefonda kenarlar kırpılır): afiş ve balon buna sığar */
  view = { x0: 0, x1: 800 }
  private lastBeg = -1
  private lastRetort = -1
  private lastCry = -1
  private lastRole = -1
  private lastFemale = -1
  private char: CharacterRenderer
  private hooks: AnimHooks
  reduced: boolean

  constructor(char: CharacterRenderer, hooks: AnimHooks, reduced: boolean) {
    this.char = char
    this.hooks = hooks
    this.reduced = reduced
  }

  /** Çalışan efekt var mı (önizleme/demo modu boşta mı) */
  get busy() { return this.effects.length > 0 || this.exprUntil > this.now }

  clear() {
    this.particles = []; this.effects = []; this.decals = []; this.texts = []; this.floaters = []
    this.bubble = null; this.banner = null; this.stars = null; this.later = []
    this.exprUntil = 0; this.exprPrio = 0
    this.char.expression = 'none'
    this.char.pose.reset()
  }

  private schedule(delay: number, fn: () => void) { this.later.push({ at: this.now + delay, fn }) }

  setExpression(e: Expression, dur: number, prio: number) {
    if (this.now < this.exprUntil && prio < this.exprPrio) return
    this.char.expression = e
    this.exprUntil = this.now + dur
    this.exprPrio = prio
  }

  // ── Yardımcılar ───────────────────────────────────────────────────────────────
  private n(count: number) { return Math.max(1, Math.round(count * (this.reduced ? 0.45 : 1))) }

  burst(at: Vec, count: number, shape: PShape, colors: readonly string[], speed: [number, number], opts: Partial<Particle> = {}) {
    const k = this.n(count)
    for (let i = 0; i < k; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
      const a = rand(0, Math.PI * 2), s = rand(speed[0], speed[1])
      this.particles.push({
        x: at.x, y: at.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - s * 0.3, life: rand(0.5, 0.9), max: 0.9,
        size: rand(5, 11), color: pick(colors), gravity: 1400, drag: 1.8, shape, rot: rand(0, 6), vr: rand(-10, 10), ...opts,
      })
    }
  }

  popText(tool: ToolId, at: Vec) {
    if (this.texts.length >= 6) this.texts.shift()
    const c = this.combo
    // kombo 10, 20, 30'u geçtikçe yazı büyür ve ara sıra coşku sözü çıkar
    const hype = HYPE.find(([min]) => c >= min)
    const text = hype && Math.random() < 0.3 ? pick(hype[1]) : pick(TEXTS[tool])
    const size = Math.round(64 + Math.min(32, c * 1.1))
    this.texts.push({ text, x: at.x + rand(-30, 30), y: at.y - 60, t: 0, life: 0.85 + Math.min(0.35, c * 0.012), color: hype?.[1].includes(text) ? '#FFC93C' : TEXT_COLORS[tool], rot: rand(-0.22, 0.22), size })
  }

  floater(text: string, at: Vec, color = '#FFFFFF') {
    if (this.floaters.length >= 8) this.floaters.shift()
    this.floaters.push({ text, x: at.x, y: at.y, t: 0, life: 1.0, color })
  }

  say(tool: ToolId, chance = 1) {
    if (Math.random() > chance) return
    if (this.char.taped > 0) { this.bubble = { text: this.muffle(), t: 0, life: 1.4 }; return }
    if (Math.random() < 0.18) { this.sayLine(); return }
    if (Math.random() < 0.3) {
      const list = ROLE_LINES[this.char.look.scene]
      this.lastRole = pickIndexAvoiding(list.length, this.lastRole)
      this.bubble = { text: list[this.lastRole], t: 0, life: 2.1 }
      return
    }
    if (this.char.look.body === 'f' && Math.random() < 0.55) {
      const list = [...(FEMALE[tool] ?? []), ...FEMALE_ANY]
      this.lastFemale = pickIndexAvoiding(list.length, this.lastFemale)
      this.bubble = { text: list[this.lastFemale], t: 0, life: 1.9 }
      return
    }
    if (Math.random() < 0.15) {
      this.lastRetort = pickIndexAvoiding(RETORTS.length, this.lastRetort)
      this.bubble = { text: RETORTS[this.lastRetort], t: 0, life: 2.2 }
      return
    }
    if (tool !== 'tickle' && Math.random() < 0.28) {
      this.lastBeg = pickIndexAvoiding(BEGGING.length, this.lastBeg)
      this.bubble = { text: BEGGING[this.lastBeg], t: 0, life: 1.6 }
      this.hooks.sound('yell', 0.7)
      return
    }
    const list = BUBBLES[tool]
    const i = pickIndexAvoiding(list.length, this.lastBubble.get(tool) ?? -1)
    this.lastBubble.set(tool, i)
    this.bubble = { text: list[i], t: 0, life: 1.7 }
  }

  /** Ağlama: gözler sıkılır, gözyaşı akar, omuzlar hıçkırıkla sarsılır (ses GameEngine'den) */
  weep() {
    this.setExpression('cry', 2.8, 5)
    const p = this.char.pose
    for (let i = 0; i < 5; i++) this.schedule(0.15 + i * 0.42, () => { p.squash.set(0.94); p.headY.impulse(160) })
    if (this.char.taped > 0) { this.bubble = { text: this.muffle(), t: 0, life: 1.4 }; return }
    this.lastCry = pickIndexAvoiding(CRYING.length, this.lastCry)
    this.bubble = { text: CRYING[this.lastCry], t: 0, life: 2.4 }
  }

  /** Ortama özgü laf (boşta beklerken de söylenir) */
  sayLine() {
    if (this.char.taped > 0) { this.bubble = { text: this.muffle(), t: 0, life: 1.4 }; return }
    const lines = sceneById(this.char.look.scene).lines
    this.lastLine = pickIndexAvoiding(lines.length, this.lastLine)
    this.bubble = { text: lines[this.lastLine], t: 0, life: 2.2 }
  }

  /** Kadın karaktere sert araç denendi: afiş, yuhalama yazısı, karakter ayıplar */
  noViolence() {
    this.showBanner('KADINA ŞİDDETE HAYIR!')
    const h = this.char.headCenter()
    if (this.texts.length >= 6) this.texts.shift()
    this.texts.push({ text: 'YUUUH!', x: clamp(h.x + rand(-60, 60), 160, 640), y: h.y - 190, t: 0, life: 1.2, color: '#D9D9E3', rot: rand(-0.15, 0.15), size: 70 })
    this.bubble = { text: pick(['Kadına el kalkmaz!', 'Ayıp, ayıp!', 'Hiç yakıştı mı sana?', 'Şiddete sıfır tolerans!', 'Elini indir bakalım!']), t: 0, life: 2.2 }
    this.setExpression('happy', 1.2, 2)
    this.char.pose.brow.impulse(6)
    this.hooks.excite(1)
  }

  /** Kışkırtma balonu */
  showBubble(text: string, life = 2.4) { this.bubble = { text, t: 0, life } }

  /** Her 10 komboda: karakter nakavt olur (yıldızlar, sersem gözler, konfeti) */
  knockout() {
    const p = this.char.pose
    p.wobble = this.reduced ? 0.35 : 1; p.headSquash.set(0.8); p.squash.set(0.85); p.armL.impulse(5); p.armR.impulse(5)
    this.stars = { t: 0, life: 2.6 }
    this.setExpression('dizzy', 2.4, 4)
    this.hooks.sound('dizzy'); this.hooks.sound('bell')
    this.hooks.excite(1)
    const h = this.char.headCenter()
    // o anki laf balonu ve vuruş yazıları "NAKAVT!" ile üst üste binmesin
    this.bubble = null
    this.texts = this.texts.filter(t => t.t > t.life * 0.6)
    this.texts.push({ text: 'NAKAVT!', x: 400, y: 150, t: 0, life: 1.4, color: '#FF4B3E', rot: -0.06, size: 92 })
    this.burst({ x: h.x, y: h.y - 120 }, 26, 'confetti', CONFETTI, [250, 650], { gravity: 600, life: 1.4, max: 1.4 })
  }

  private addDecal(d: Decal) {
    if (this.decals.length >= 7) this.decals.shift()
    this.decals.push(d)
  }

  showBanner(text: string) { this.banner = { text, t: 0, life: 2.3 } }

  private shake(a: number) { if (!this.reduced) this.hooks.shake(a) }

  // ── Tetikleme ────────────────────────────────────────────────────────────────
  trigger(tool: ToolId, at: Vec, zone: 'head' | 'body' | 'none') {
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift()
    const head = this.char.headCenter()
    const target = zone === 'head' ? at : head
    const side: 1 | -1 = at.x >= head.x ? 1 : -1
    // el gelirken karakter gözünü sıkıp yüzünü kaçırır (vuruş anı bunu ezer)
    if (!['tickle', 'loan', 'shock', 'spider', 'confetti', 'salon'].includes(tool)) this.flinch(side)
    switch (tool) {
      case 'slap': this.effects.push(this.slapSwing(target, side)); break
      case 'punch': this.effects.push(this.gloveSpring(target, side)); break
      case 'slipper': this.effects.push(this.slipperThrow(side)); break
      case 'bat': this.effects.push(this.batSwing(target, side)); break
      case 'pie': this.effects.push(this.pieThrow(target, side)); break
      case 'water': this.effects.push(this.waterSquirt(target, side)); break
      case 'dizzy': this.effects.push(this.chickenBop(side)); break
      case 'tickle': this.effects.push(this.feather(zone === 'body' ? at : this.char.bodyToWorld({ x: rand(-60, 60), y: -150 }))); break
      case 'shock': this.effects.push(this.shockZap(side)); break
      case 'pillow': this.effects.push(this.batSwing(target, side, true)); break
      case 'spider': this.effects.push(this.spiderDrop(side)); break
      case 'tape': this.effects.push(this.tapeMouth(side)); break
      case 'salon': this.effects.push(this.salonPrank(side)); break
      case 'confetti': this.effects.push(this.confettiCannon(target, side)); break
      case 'flour': this.effects.push(this.flourSack(target, side)); break
      case 'fish': this.effects.push(this.slapSwing(target, side, true)); break
      case 'goldslipper': this.effects.push(this.slipperThrow(side, true)); break
      case 'loan': this.effects.push(this.loanStamp(side)); break
    }
  }

  /** Vuruştan hemen önce irkilme: gözler sıkılır, kafa gelen elden kaçar, omuzlar kalkar */
  private flinch(side: 1 | -1) {
    this.setExpression('shut', 0.3, 1)
    const p = this.char.pose
    p.headX.impulse(-side * 260); p.headRot.impulse(-side * 2.2); p.squash.impulse(-0.6); p.brow.impulse(-3)
  }

  /** Darbe: yüz titrer ve iz kalır + vuruş hissi (beyaz parlama, şok halkası, motorun donma/tepme/titreşimi) */
  private strike(at: Vec, side: 1 | -1, power: number, kind?: DamageKind) {
    this.char.impact(at, side, power, kind)
    this.char.flash = Math.min(1, 0.55 + power * 0.3)
    this.hooks.hit?.(at, power)
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift()
    const ang = rand(0, Math.PI)
    const self: Effect = {
      t: 0, dur: 0.24,
      update: (dt) => { self.t += dt },
      draw: (ctx) => {
        const u = self.t / self.dur, r = 30 + easeOutCubic(u) * (90 + 60 * power)
        ctx.save()
        ctx.globalAlpha = (1 - u) * 0.9
        ctx.strokeStyle = '#FFFFFF'; ctx.lineWidth = 10 * (1 - u) + 2
        ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, Math.PI * 2); ctx.stroke()
        // ışınsal darbe çizgileri
        ctx.lineCap = 'round'; ctx.lineWidth = 6 * (1 - u) + 1
        for (let i = 0; i < 8; i++) {
          const a = ang + (i / 8) * Math.PI * 2, r0 = r * 0.55, r1 = r * (0.95 + (i % 2) * 0.35)
          ctx.beginPath(); ctx.moveTo(at.x + Math.cos(a) * r0, at.y + Math.sin(a) * r0); ctx.lineTo(at.x + Math.cos(a) * r1, at.y + Math.sin(a) * r1); ctx.stroke()
        }
        if (u < 0.35) {
          const g = ctx.createRadialGradient(at.x, at.y, 0, at.x, at.y, r * 0.8)
          g.addColorStop(0, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)')
          ctx.globalAlpha = 1 - u / 0.35; ctx.fillStyle = g
          ctx.beginPath(); ctx.arc(at.x, at.y, r * 0.8, 0, Math.PI * 2); ctx.fill()
        }
        ctx.restore()
      },
    }
    this.effects.push(self)
  }

  // Tokat: dev çizgi film eli yandan savrulur, yanakta kırmızı el izi kalır
  private slapSwing(target: Vec, side: 1 | -1, fish = false): Effect {
    const IN = 0.15
    let hit = false
    this.hooks.sound('whoosh')
    const self: Effect = {
      t: 0, dur: 0.5,
      update: (dt) => { self.t += dt; if (!hit && self.t >= IN) { hit = true; if (fish) this.fishImpact(target, side); else this.slapImpact(target, side) } },
      draw: (ctx) => {
        const t = self.t
        const u = t < IN ? easeInCubic(t / IN) : 1 - easeOutCubic(Math.min(1, (t - IN) / 0.3)) * 0.8
        const x = target.x + side * lerp(430, 70, u), y = target.y + lerp(-60, 10, u)
        ctx.save(); ctx.globalAlpha = t > 0.35 ? clamp(1 - (t - 0.35) / 0.15, 0, 1) : 1
        // hız çizgileri
        if (t < IN + 0.05) {
          ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 6; ctx.lineCap = 'round'
          for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(x + side * 90, y + i * 34); ctx.lineTo(x + side * 190, y + i * 34); ctx.stroke() }
        }
        ctx.translate(x, y); ctx.rotate(side * (0.35 - u * 0.5)); ctx.scale(side, 1)
        if (fish) drawFish(ctx); else drawCartoonHand(ctx)
        ctx.restore()
      },
    }
    return self
  }

  private slapImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 1, 'slap')
    const p = this.char.pose
    p.headRot.impulse(-side * 11); p.headX.impulse(-side * 950); p.jaw.impulse(6); p.lean.impulse(-side * 0.9)
    p.armL.impulse(rand(3, 6)); p.armR.impulse(rand(3, 6))
    this.addDecal({ kind: 'hand', t: 0, life: 4.5, blobs: [], x: side * FACE_W * 0.24, y: FACE_H * 0.06, rot: side * rand(0.1, 0.4) })
    this.char.blush = 1
    this.setExpression('shut', 0.45, 2)
    this.schedule(0.45, () => this.setExpression('shock', 0.7, 1))
    this.hooks.sound('slap')
    if (Math.random() < 0.45) this.schedule(0.12, () => this.hooks.sound('yell'))
    this.popText('slap', at)
    this.burst(at, 12, 'spark', ['#FFFFFF', '#FFB3C7', '#FFE066'], [250, 600], { gravity: 300 })
    this.shake(11)
    this.say('slap', 0.4)
  }

  // Boks eldiveni: ekran kenarından yaylı kolla fırlar, kafa geriye savrulur
  private gloveSpring(target: Vec, side: 1 | -1): Effect {
    const base = { x: side > 0 ? 880 : -80, y: clamp(target.y + 30, 200, 900) }
    const reach = { x: target.x + side * 70, y: target.y + 10 }
    const OUT = 0.11
    let hit = false
    this.hooks.sound('boing', 0.6)
    const self: Effect = {
      t: 0, dur: 0.55,
      update: (dt) => { self.t += dt; if (!hit && self.t >= OUT) { hit = true; this.punchImpact(target, side) } },
      draw: (ctx) => {
        const t = self.t
        const u = t < OUT ? easeOutCubic(t / OUT) : t < 0.22 ? 1 : 1 - easeInCubic(Math.min(1, (t - 0.22) / 0.3))
        const g = { x: lerp(base.x, reach.x, u), y: lerp(base.y, reach.y, u) }
        // yay (zikzak)
        const n = 12, dx = g.x - base.x, dy = g.y - base.y, len = Math.hypot(dx, dy) || 1
        const nx = -dy / len, ny = dx / len
        ctx.strokeStyle = '#9AA4AF'; ctx.lineWidth = 8; ctx.lineJoin = 'round'
        ctx.beginPath(); ctx.moveTo(base.x, base.y)
        for (let i = 1; i < n; i++) { const k = i / n, o = (i % 2 ? 1 : -1) * 22; ctx.lineTo(base.x + dx * k + nx * o, base.y + dy * k + ny * o) }
        ctx.lineTo(g.x, g.y); ctx.stroke()
        ctx.save(); ctx.translate(g.x, g.y); ctx.rotate(Math.atan2(-dy, -dx) + Math.PI)
        ctx.fillStyle = '#F4F1E8'; ctx.beginPath(); ctx.roundRect(-74, -34, 34, 68, 10); ctx.fill()
        ctx.fillStyle = '#D7263D'; ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 5
        ctx.beginPath(); ctx.ellipse(0, 0, 62, 54, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.beginPath(); ctx.ellipse(-14, -44, 30, 18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.fillStyle = 'rgba(255,255,255,0.3)'; ctx.beginPath(); ctx.ellipse(10, 18, 30, 12, 0, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
      },
    }
    return self
  }

  private punchImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 1.3, 'punch')
    const p = this.char.pose
    p.headRot.impulse(-side * 7); p.headX.impulse(-side * 1150); p.headY.impulse(-260); p.headSquash.set(0.78)
    p.lean.impulse(-side * 1.5); p.squash.set(0.9); p.jaw.impulse(9); p.armL.impulse(5); p.armR.impulse(5)
    this.setExpression('googly', 1.1, 2)
    this.hooks.sound('punch')
    if (Math.random() < 0.5) this.schedule(0.15, () => this.hooks.sound('yell'))
    this.popText('punch', at)
    this.burst(at, 16, 'spark', ['#FFE066', '#FFFFFF', '#FF8FB1'], [300, 750], { gravity: 250 })
    this.shake(16)
    this.say('punch', 0.4)
  }

  // Terlik: köşeden dönerek uçar, kafaya iner, sekip düşer; kafada çizgi film şişliği kalır
  private slipperThrow(side: 1 | -1, gold = false): Effect {
    const start = { x: 400 + side * 560, y: -160 }
    const off = rand(-30, 30)
    const top = () => this.char.headToWorld({ x: off, y: -FACE_H * 0.42 })
    let aim = top()
    const FLY = 0.42
    let hit = false
    let b = { x: 0, y: 0, vx: 0, vy: 0, r: 0 }
    this.hooks.sound('whoosh')
    const self: Effect = {
      t: 0, dur: 1.4,
      update: (dt) => {
        self.t += dt
        if (!hit) aim = top()
        if (!hit && self.t >= FLY) { hit = true; b = { x: aim.x, y: aim.y, vx: side * 240, vy: -600, r: 0 }; this.slipperImpact(aim, side, gold) }
        if (hit) { b.vy += 1700 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += side * 11 * dt }
      },
      draw: (ctx) => {
        let x: number, y: number, r: number
        if (!hit) {
          const u = Math.min(1, self.t / FLY), ctrl = { x: lerp(start.x, aim.x, 0.5), y: Math.min(start.y, aim.y) - 120 }
          x = (1 - u) ** 2 * start.x + 2 * (1 - u) * u * ctrl.x + u * u * aim.x
          y = (1 - u) ** 2 * start.y + 2 * (1 - u) * u * ctrl.y + u * u * aim.y
          r = -side * u * Math.PI * 4
        } else { x = b.x; y = b.y; r = b.r }
        ctx.save(); ctx.globalAlpha = hit ? clamp(1 - (self.t - 1.0) / 0.4, 0, 1) : 1
        ctx.translate(x, y); ctx.rotate(r)
        drawSlipper(ctx, gold)
        if (gold && Math.random() < 0.5) this.burst({ x, y }, 1, 'spark', ['#FFE066', '#FFFFFF'], [40, 120], { gravity: 100 })
        ctx.restore()
      },
    }
    return self
  }

  private slipperImpact(at: Vec, side: 1 | -1, gold = false) {
    this.strike(at, side, 0.9, 'slipper')
    const p = this.char.pose
    p.headSquash.set(0.68); p.headY.impulse(380); p.squash.set(0.84); p.headRot.impulse(side * 3); p.jaw.impulse(7)
    const local = this.char.toHeadLocal(at)
    this.addDecal({ kind: 'bump', t: 0, life: 6, blobs: [], x: clamp(local.x, -70, 70), y: -FACE_H * 0.44, rot: rand(-0.3, 0.3) })
    this.setExpression('shut', 0.5, 2)
    this.schedule(0.5, () => this.setExpression('shock', 0.8, 1))
    this.hooks.sound('thwack')
    if (Math.random() < 0.4) this.schedule(0.18, () => this.hooks.sound('yell'))
    this.popText(gold ? 'goldslipper' : 'slipper', at)
    this.burst(at, gold ? 26 : 10, 'spark', gold ? ['#FFD54A', '#FFF3B0', '#FFFFFF', '#E0A800'] : ['#FFE066', '#FFFFFF'], [200, gold ? 700 : 500], { gravity: 300 })
    if (gold) this.hooks.sound('cash')
    this.shake(gold ? 13 : 10)
    this.say(gold ? 'goldslipper' : 'slipper', gold ? 0.8 : 0.5)
  }

  // Beyzbol sopası (çizgi film, iri tahta): yandan savrulup kafaya iner. Yastık da aynı savuruşu kullanır.
  private batSwing(target: Vec, side: 1 | -1, pillow = false): Effect {
    const len = 300
    const dir = { x: side, y: -0.35 }, m = Math.hypot(dir.x, dir.y)
    const pivot = { x: target.x + (dir.x / m) * len, y: target.y + (dir.y / m) * len }
    const hitA = Math.atan2(target.y - pivot.y, target.x - pivot.x)
    const startA = hitA - side * 1.7
    let hit = false
    const self: Effect = {
      t: 0, dur: 0.62,
      update: (dt) => {
        self.t += dt
        if (!hit && self.t >= 0.27) { hit = true; if (pillow) this.pillowImpact(target, side); else this.batImpact(target, side) }
      },
      draw: (ctx) => {
        const t = self.t
        let a: number
        if (t < 0.12) a = startA - side * 0.25 * easeOutCubic(t / 0.12)
        else if (t < 0.27) a = lerp(startA - side * 0.25, hitA, easeInCubic((t - 0.12) / 0.15))
        else a = hitA - side * 0.55 * easeOutCubic(Math.min(1, (t - 0.27) / 0.35))
        const alpha = t > 0.45 ? clamp(1 - (t - 0.45) / 0.17, 0, 1) : 1
        ctx.save(); ctx.globalAlpha = alpha
        ctx.translate(pivot.x, pivot.y); ctx.rotate(a)
        if (pillow) { drawPillow(ctx, len); ctx.restore(); return }
        drawBat(ctx, len)
        ctx.restore()
      },
    }
    return self
  }

  private batImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 1.15, 'bat')
    const p = this.char.pose
    p.headRot.impulse(-side * 7); p.headX.impulse(-side * 700); p.headSquash.set(0.8); p.jaw.impulse(7); p.lean.impulse(-side * 1.2)
    this.setExpression('shut', 0.6, 2)
    this.hooks.sound('bat')
    if (Math.random() < 0.5) this.schedule(0.14, () => this.hooks.sound('yell'))
    this.popText('bat', at)
    this.burst(at, 12, 'spark', ['#FFFFFF', '#FFE066', '#F5B700'], [280, 700], { gravity: 300 })
    this.shake(13)
    this.say('bat', 0.35)
  }

  // Kremalı pasta: aşağıdan kavis çizerek uçar, yüze yapışır
  private pieThrow(target: Vec, side: 1 | -1): Effect {
    const start = { x: 400 + side * 520, y: 1080 }
    const ctrl = { x: lerp(start.x, target.x, 0.5), y: Math.min(start.y, target.y) - 260 }
    let hit = false
    this.hooks.sound('whoosh')
    const self: Effect = {
      t: 0, dur: 0.44,
      update: (dt) => { self.t += dt; if (!hit && self.t >= self.dur) { hit = true; this.pieImpact(target, side) } },
      draw: (ctx) => {
        if (hit) return
        const u = easeInCubic(Math.min(1, self.t / self.dur)) * 0.6 + Math.min(1, self.t / self.dur) * 0.4
        const x = (1 - u) ** 2 * start.x + 2 * (1 - u) * u * ctrl.x + u * u * target.x
        const y = (1 - u) ** 2 * start.y + 2 * (1 - u) * u * ctrl.y + u * u * target.y
        const s = lerp(0.55, 1.15, u)
        ctx.save(); ctx.translate(x, y); ctx.rotate(-side * u * 4); ctx.scale(s, s)
        ctx.fillStyle = '#B9BDC7'; ctx.beginPath(); ctx.ellipse(0, 14, 72, 22, 0, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#D9A066'; ctx.beginPath(); ctx.ellipse(0, 6, 66, 22, 0, 0, Math.PI * 2); ctx.fill()
        ctx.fillStyle = '#FFFDF6'
        for (let i = -3; i <= 3; i++) { ctx.beginPath(); ctx.arc(i * 18, -4 - Math.abs(i % 2) * 6, 20, 0, Math.PI * 2); ctx.fill() }
        ctx.fillStyle = '#E3263B'; ctx.beginPath(); ctx.arc(0, -22, 10, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
      },
    }
    return self
  }

  private pieImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 0.7, 'pie')
    const p = this.char.pose
    p.headSquash.set(0.72); p.headRot.impulse(-side * 4); p.headY.impulse(-260); p.lean.impulse(-side * 0.6)
    const local = this.char.toHeadLocal(at)
    const cx = clamp(local.x, -FACE_W * 0.3, FACE_W * 0.3), cy = clamp(local.y, -FACE_H * 0.25, FACE_H * 0.3)
    const blobs = Array.from({ length: 10 }, () => ({ x: cx + rand(-70, 70), y: cy + rand(-60, 50), r: rand(20, 44), drip: 0, speed: 0 }))
    for (let i = 0; i < 4; i++) blobs.push({ x: cx + rand(-60, 60), y: cy + rand(10, 40), r: rand(10, 16), drip: 0, speed: rand(18, 40) })
    this.addDecal({ kind: 'cream', t: 0, life: 6, blobs })
    this.setExpression('shut', 1.0, 2)
    this.schedule(1.0, () => this.setExpression('shock', 0.9, 1))
    this.hooks.sound('splat')
    if (Math.random() < 0.5) this.schedule(0.35, () => this.hooks.sound('yell'))
    this.popText('pie', at)
    this.burst(at, 20, 'cream', ['#FFFDF6', '#FFF1D6', '#F7D9B5'], [200, 600])
    this.shake(9)
    this.say('pie', 0.5)
    // tepsi kafadan kayıp düşer
    const tin = { x: at.x, y: at.y, vx: side * rand(120, 260), vy: -320, rot: 0, vr: side * 6 }
    const fall: Effect = {
      t: 0, dur: 1.2,
      update: (dt) => { fall.t += dt; tin.vy += 1500 * dt; tin.x += tin.vx * dt; tin.y += tin.vy * dt; tin.rot += tin.vr * dt },
      draw: (ctx) => {
        ctx.save(); ctx.globalAlpha = clamp(1 - (fall.t - 0.8) / 0.4, 0, 1); ctx.translate(tin.x, tin.y); ctx.rotate(tin.rot)
        ctx.fillStyle = '#B9BDC7'; ctx.beginPath(); ctx.ellipse(0, 0, 70, 20, 0, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = '#8D929E'; ctx.lineWidth = 4; ctx.stroke(); ctx.restore()
      },
    }
    this.effects.push(fall)
  }

  // Su tabancası: ekran kenarından fışkırır, yüz ıslanır, karakter köpek gibi silkelenir
  private waterSquirt(target: Vec, side: 1 | -1): Effect {
    const gun = { x: side > 0 ? 770 : 30, y: clamp(target.y + 170, 200, 900) }
    const ang = Math.atan2(target.y - gun.y, target.x - gun.x)
    const muzzle = { x: gun.x + Math.cos(ang) * 90, y: gun.y + Math.sin(ang) * 90 }
    const travel = Math.hypot(target.x - muzzle.x, target.y - muzzle.y)
    const speed = 1500
    let wet = false, shook = false, emit = 0
    const self: Effect = {
      t: 0, dur: 1.15,
      update: (dt) => {
        self.t += dt
        if (self.t > 0.06 && self.t < 0.6) {
          emit += dt * 90
          while (emit >= 1) {
            emit -= 1
            if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
            const a = ang + rand(-0.035, 0.035)
            this.particles.push({ x: muzzle.x, y: muzzle.y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: travel / speed, max: travel / speed,
              size: rand(7, 12), color: '#7FD3FF', gravity: 0, drag: 0, shape: 'stream', rot: 0, vr: 0 })
          }
        }
        if (!wet && self.t >= 0.06 + travel / speed) { wet = true; this.waterImpact(target, side) }
        if (!shook && self.t >= 0.72) { shook = true; this.dogShake() }
      },
      draw: (ctx) => {
        const slide = self.t < 0.08 ? easeOutCubic(self.t / 0.08) : self.t > 0.7 ? 1 - easeInCubic(Math.min(1, (self.t - 0.7) / 0.2)) : 1
        if (slide <= 0) return
        ctx.save()
        ctx.translate(gun.x + side * (1 - slide) * 160, gun.y); ctx.rotate(ang)
        ctx.fillStyle = '#FF7A1A'; ctx.beginPath(); ctx.roundRect(-40, -26, 120, 52, 18); ctx.fill()
        ctx.fillStyle = '#2E86DE'; ctx.beginPath(); ctx.roundRect(60, -12, 34, 24, 8); ctx.fill()
        ctx.beginPath(); ctx.roundRect(-30, -54, 60, 34, 14); ctx.fill()
        ctx.fillStyle = '#1B1F3B'; ctx.beginPath(); ctx.roundRect(-34, 18, 28, 60, 10); ctx.fill()
        ctx.restore()
      },
    }
    this.hooks.sound('splash')
    return self
  }

  private waterImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 0.3, 'water')
    const p = this.char.pose
    p.headRot.impulse(-side * 3); p.headSquash.set(0.88); p.jaw.impulse(5)
    const local = this.char.toHeadLocal(at)
    const blobs = Array.from({ length: 9 }, () => ({ x: clamp(local.x + rand(-90, 90), -FACE_W * 0.42, FACE_W * 0.42), y: clamp(local.y + rand(-70, 40), -FACE_H * 0.4, FACE_H * 0.3), r: rand(6, 11), drip: 0, speed: rand(30, 70) }))
    this.addDecal({ kind: 'wet', t: 0, life: 4.5, blobs })
    this.setExpression('shut', 0.7, 2)
    this.popText('water', at)
    this.hooks.sound('wethit')
    this.burst(at, 18, 'drop', ['#5BC0EB', '#9ADCFF', '#E8F7FF'], [250, 700])
    this.shake(5)
    this.say('water', 0.45)
  }

  private dogShake() {
    const p = this.char.pose
    for (let i = 0; i < 4; i++) this.schedule(i * 0.09, () => { p.headRot.impulse((i % 2 ? 1 : -1) * 9); this.burst(this.char.headCenter(), 6, 'drop', ['#5BC0EB', '#9ADCFF'], [400, 800]) })
    this.setExpression('shock', 0.8, 1)
    this.hooks.sound('splash', 0.5)
  }

  // Gıdıklama: tüy gövdede kıpırdar, karakter kahkahayla titrer
  private feather(at: Vec): Effect {
    const p = this.char.pose
    p.jitter = this.reduced ? 0.3 : 1
    p.armL.impulse(4); p.armR.impulse(-3)
    this.char.blush = 1
    this.setExpression('laugh', 1.4, 2)
    this.hooks.sound('giggle')
    this.popText('tickle', at)
    this.say('tickle', 0.6)
    let flap = 0
    const self: Effect = {
      t: 0, dur: 1.1,
      update: (dt) => {
        self.t += dt; flap += dt
        if (flap > 0.13 && self.t < 0.95) { flap = 0; p.jaw.impulse(9); p.squash.impulse(0.6) }
      },
      draw: (ctx) => {
        const a = self.t < 0.12 ? easeOutCubic(self.t / 0.12) : self.t > 0.9 ? clamp(1 - (self.t - 0.9) / 0.2, 0, 1) : 1
        ctx.save(); ctx.globalAlpha = a
        ctx.translate(at.x + Math.sin(self.t * 28) * 34, at.y + Math.cos(self.t * 19) * 10); ctx.rotate(-0.7 + Math.sin(self.t * 30) * 0.45)
        // tüy
        ctx.fillStyle = '#FF7AA8'
        ctx.beginPath(); ctx.moveTo(0, -110); ctx.bezierCurveTo(46, -80, 40, 10, 0, 40); ctx.bezierCurveTo(-40, 10, -46, -80, 0, -110); ctx.fill()
        ctx.strokeStyle = '#C2185B'; ctx.lineWidth = 4
        ctx.beginPath(); ctx.moveTo(0, -100); ctx.lineTo(0, 80); ctx.stroke()
        ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 2
        for (let i = -80; i < 20; i += 14) { ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(22, i - 12); ctx.moveTo(0, i); ctx.lineTo(-22, i - 12); ctx.stroke() }
        ctx.restore()
      },
    }
    return self
  }

  // Lastik tavuk: yukarıdan kafaya iner, yıldızlar döner
  private chickenBop(side: 1 | -1): Effect {
    const top = () => this.char.headToWorld({ x: 0, y: -FACE_H * 0.62 })
    const startOff = { x: side * 160, y: -520 }
    let hit = false
    let bounce = { x: 0, y: 0, vx: 0, vy: 0, r: 0 }
    const self: Effect = {
      t: 0, dur: 1.25,
      update: (dt) => {
        self.t += dt
        if (!hit && self.t >= 0.32) {
          hit = true
          const tp = top()
          bounce = { x: tp.x, y: tp.y, vx: side * 260, vy: -650, r: 0 }
          this.dizzyImpact(tp, side)
        }
        if (hit) { bounce.vy += 1800 * dt; bounce.x += bounce.vx * dt; bounce.y += bounce.vy * dt; bounce.r += side * 9 * dt }
      },
      draw: (ctx) => {
        let x: number, y: number, r: number
        if (!hit) {
          const tp = top(), u = easeInCubic(self.t / 0.32)
          x = tp.x + startOff.x * (1 - u); y = tp.y + startOff.y * (1 - u); r = side * (1 - u) * 2.4 - side * 0.4
        } else { x = bounce.x; y = bounce.y; r = bounce.r }
        ctx.save(); ctx.globalAlpha = hit ? clamp(1 - (self.t - 0.9) / 0.35, 0, 1) : 1
        ctx.translate(x, y); ctx.rotate(r + Math.PI)
        // lastik tavuk
        ctx.fillStyle = '#FFD84D'; ctx.strokeStyle = '#C79A00'; ctx.lineWidth = 4
        ctx.beginPath(); ctx.ellipse(0, 40, 40, 90, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.beginPath(); ctx.arc(0, -60, 32, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
        ctx.fillStyle = '#E3263B'; for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.arc(i * 12, -92, 11, 0, Math.PI * 2); ctx.fill() }
        ctx.fillStyle = '#FF9F1C'; ctx.beginPath(); ctx.moveTo(-10, -50); ctx.lineTo(10, -50); ctx.lineTo(0, -22); ctx.fill()
        ctx.fillStyle = '#1B1F3B'; for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 13, -66, 5, 0, Math.PI * 2); ctx.fill() }
        ctx.strokeStyle = '#FF9F1C'; ctx.lineWidth = 6
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * 14, 120); ctx.lineTo(s * 22, 168); ctx.stroke() }
        ctx.restore()
      },
    }
    return self
  }

  private dizzyImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 0.8, 'bonk')
    const p = this.char.pose
    p.headSquash.set(0.74); p.squash.set(0.86); p.headRot.impulse(side * 4); p.wobble = this.reduced ? 0.35 : 1
    this.stars = { t: 0, life: 2.7 }
    this.setExpression('dizzy', 2.7, 3)
    this.hooks.sound('bonk', 0.8)
    this.schedule(0.18, () => this.hooks.sound('dizzy'))
    this.popText('dizzy', at)
    this.burst(at, 10, 'spark', ['#FFE066', '#FFFFFF'], [250, 500], { gravity: 300 })
    this.shake(10)
    this.schedule(0.9, () => this.say('dizzy', 0.8))
  }

  // Elektrik: tepeden yıldırım iner; karakter titreyip yanıp söner, saçları dikilir, yüzü isle kararır, kafasından duman çıkar
  private shockZap(side: 1 | -1): Effect {
    const IN = 0.12, ZAP = 1.0
    let hit = false
    this.hooks.sound('zap')
    const self: Effect = {
      t: 0, dur: IN + ZAP + 0.1,
      update: (dt) => {
        self.t += dt
        if (!hit && self.t >= IN) { hit = true; this.shockImpact(side) }
        const on = hit && self.t < IN + ZAP
        this.char.zap = on ? 1 : 0
        if (on) {
          this.char.pose.jitter = Math.max(this.char.pose.jitter, 0.9)
          if (Math.random() < dt * 30) {
            const h = this.char.headCenter(), a = rand(0, Math.PI * 2), r = rand(90, 190)
            this.burst({ x: h.x + Math.cos(a) * r, y: h.y + 80 + Math.sin(a) * r * 1.4 }, 2, 'spark', ['#FFF6A8', '#FFFFFF', '#9BE7FF'], [150, 420], { gravity: 250 })
          }
        }
      },
      draw: (ctx) => {
        const t = self.t, h = this.char.headCenter()
        ctx.save()
        if (t < IN + 0.07) {
          const u = clamp(t / IN, 0, 1), top = { x: h.x + side * 90, y: -420 }
          drawBolt(ctx, top, { x: lerp(top.x, h.x, u), y: lerp(top.y, h.y - 120, u) }, 26, '#FFF06B')
        }
        if (hit && t < IN + ZAP) {
          // vücudu saran kıvılcım arkları (her karede yeniden: çıtırdar)
          for (let i = 0; i < 4; i++) {
            const a = rand(0, Math.PI * 2), r1 = rand(120, 170), a2 = a + rand(0.5, 1.2)
            drawBolt(ctx, { x: h.x + Math.cos(a) * r1, y: h.y + Math.sin(a) * r1 }, { x: h.x + Math.cos(a2) * r1, y: h.y + Math.sin(a2) * r1 }, 12, i % 2 ? '#9BE7FF' : '#FFF06B')
          }
          for (let i = 0; i < 2; i++) {
            const p1 = this.char.bodyToWorld({ x: rand(-170, 170), y: rand(-300, 40) }), p2 = this.char.bodyToWorld({ x: rand(-170, 170), y: rand(-300, 40) })
            drawBolt(ctx, p1, p2, 10, '#FFF06B')
          }
          if (Math.sin(t * 48) > 0.55) { ctx.fillStyle = 'rgba(255,250,210,0.13)'; ctx.fillRect(-600, -1200, 2000, 2400) }
        }
        ctx.restore()
      },
    }
    return self
  }

  private shockImpact(side: 1 | -1) {
    const p = this.char.pose, h = this.char.headCenter()
    p.armL.impulse(10); p.armR.impulse(10); p.jaw.impulse(11); p.headY.impulse(-320); p.squash.set(1.12)
    this.strike(h, side, 0.6, 'shock')
    this.char.soot = 1
    this.char.blush = 0
    this.setExpression('shock', 1.05, 3)
    this.schedule(1.05, () => this.setExpression('dizzy', 1.3, 2))
    this.hooks.sound('buzz')
    this.schedule(0.15, () => this.hooks.sound('yell'))
    this.schedule(0.45, () => this.hooks.sound('zap'))
    this.popText('shock', h)
    this.shake(9)
    this.hooks.excite(0.6)
    // elektrik bitince kafadan duman tüter
    for (let i = 0; i < 4; i++) this.schedule(1.0 + i * 0.25, () => {
      const top = this.char.headToWorld({ x: rand(-60, 60), y: -FACE_H * 0.5 })
      this.burst(top, 3, 'smoke', ['rgba(70,70,78,0.55)', 'rgba(120,120,130,0.5)'], [30, 90], { gravity: -140, drag: 1.4, life: 1.5, max: 1.5, size: 16 })
    })
    this.schedule(1.1, () => this.say('shock', 0.9))
  }

  // Kredi çek: dev mühür alnına "KREDİ ONAY" basar; ceplerinden paralar fırlar, havada tutuşup kül olur
  private loanStamp(side: 1 | -1): Effect {
    const IN = 0.32
    let hit = false
    this.hooks.sound('whoosh')
    const spot = () => this.char.headToWorld({ x: 0, y: -FACE_H * 0.17 })
    const self: Effect = {
      t: 0, dur: IN + 0.45,
      update: (dt) => { self.t += dt; if (!hit && self.t >= IN) { hit = true; this.loanImpact(spot(), side) } },
      draw: (ctx) => {
        const t = self.t, s0 = spot()
        let y: number, a = 1
        if (t < IN) y = lerp(-380, s0.y - 70, easeInCubic(t / IN))
        else { const u = clamp((t - IN) / 0.45, 0, 1); y = s0.y - 70 - easeOutCubic(u) * 160; a = 1 - u }
        ctx.save(); ctx.globalAlpha = a; ctx.translate(s0.x + side * 6, y); ctx.rotate(side * -0.08)
        drawRubberStamp(ctx)
        ctx.restore()
      },
    }
    return self
  }

  private lastLoan = -1

  private loanImpact(at: Vec, side: 1 | -1) {
    const p = this.char.pose
    p.headY.impulse(460); p.headSquash.set(0.78); p.squash.set(0.9); p.jaw.impulse(6)
    this.strike(at, side, 0.7, 'stamp')
    this.addDecal({ kind: 'stamp', t: 0, life: 4.5, blobs: [], x: rand(-10, 10), y: -FACE_H * 0.17, rot: rand(-0.18, 0.08) })
    this.hooks.sound('stamp')
    this.setExpression('shock', 0.9, 2)
    this.popText('loan', at)
    const debt = pick([75_000, 250_000, 500_000, 1_000_000])
    this.shake(7)
    // her seferinde farklı bir senaryo (aynısı art arda gelmez)
    this.lastLoan = pickIndexAvoiding(5, this.lastLoan)
    // her senaryoda aynı sıra: önce imza inkârı, sonra senaryo, sonra korkulu sorular, en sonda "icralık oldum"
    this.schedule(0.25, () => this.speak(['Benim imzam yok ki?!', 'Ben imza atmadım ki!', 'İmza benim değil!'], 1.4))
    this.schedule(2.6, () => this.speak(['Kaç faizle çektin?!', 'Kaç taksit bu?!', 'Kefil kim gösterildi?!', 'Benim adıma mı çektin?!', 'Ben başvursam kredi onaylanmaz…'], 1.8))
    this.schedule(4.3, () => this.speak(['Eyvah, icralık olmuşum!', 'Eyvah, kara listeye girdim!', 'Haciz kapıda mı?!'], 2))
    switch (this.lastLoan) {
      case 0: this.loanBurn(at, debt); break
      case 1: this.loanPhone(at, side, debt); break
      case 2: this.loanSeizure(at, debt); break
      case 3: this.loanFaint(at, side); break
      default: this.loanPockets(at, debt)
    }
  }

  private debtText(at: Vec, amount: number, color = '#FF4B3E') {
    this.floater(`-${amount.toLocaleString('tr-TR')} ₺ BORÇ`, { x: clamp(at.x, 190, 610), y: at.y - 150 }, color)
  }

  /** Ağlama: gözlerden yaş damlaları */
  private cry(delay: number, count = 7) {
    const f = this.char.face.features
    this.schedule(delay, () => { this.setExpression('cry', 0.17 * count + 0.6, 2); this.hooks.sound('cry') })
    for (let i = 0; i < count; i++) this.schedule(delay + i * 0.17, () => {
      for (const e of [f.leftEye, f.rightEye]) {
        const w = this.char.headToWorld(this.char.featureLocal({ x: e.x, y: e.y + 0.04 }))
        this.burst(w, 1, 'drop', ['#7FD3FF', '#BDEBFF'], [60, 160], { gravity: 900, size: 7 })
      }
    })
  }

  /** Senaryo 1: paralar ceplerden fırlar, havada tutuşup kül olur */
  private loanBurn(at: Vec, debt: number) {
    this.debtText(at, debt)
    this.schedule(0.22, () => {
      this.hooks.sound('cash')
      const pocket = this.char.bodyToWorld({ x: 0, y: -110 })
      for (let i = 0; i < this.n(14); i++) {
        if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
        const life = rand(1.6, 2.1)
        this.particles.push({
          x: pocket.x + rand(-90, 90), y: pocket.y + rand(-30, 30), vx: rand(-300, 300), vy: rand(-720, -420), life, max: life,
          size: rand(26, 34), color: '#7BC47F', gravity: 420, drag: 1.5, shape: 'bill', rot: rand(-1, 1), vr: rand(-5, 5), burnAt: life - rand(0.45, 0.7),
        })
      }
    })
    this.schedule(0.7, () => this.hooks.sound('fire'))
    this.schedule(1.5, () => this.speak(['Paralarım yanıyor!', 'Daha ilk taksit bile ödenmedi!', 'Kredi kartım da mı?!']))
    this.cry(1.0)
  }

  /** Senaryo 2: banka arar; faiz binerken karakter terler */
  private loanPhone(at: Vec, side: 1 | -1, debt: number) {
    this.debtText(at, debt)
    const self: Effect = {
      t: 0, dur: 2.6,
      update: (dt) => { self.t += dt },
      draw: (ctx) => {
        const t = self.t, ring = t < 1.9
        const pos = this.char.headToWorld({ x: side * FACE_W * 0.72, y: FACE_H * 0.05 })
        const pop = t < 0.18 ? easeOutBack(t / 0.18) : 1, fade = clamp((self.dur - t) / 0.3, 0, 1)
        ctx.save(); ctx.globalAlpha = fade; ctx.translate(pos.x + (ring ? rand(-4, 4) : 0), pos.y + (ring ? rand(-3, 3) : 0)); ctx.scale(pop, pop); ctx.rotate(side * 0.12)
        drawPhone(ctx, ring ? t : -1)
        ctx.restore()
      },
    }
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift()
    this.effects.push(self)
    this.hooks.sound('ring')
    this.schedule(1.3, () => this.speak(['Alo? Banka mı?!', 'Taksit mi gecikti?!', 'Ben aramadım ki!']))
    this.schedule(1.25, () => {
      this.floater('FAİZ +%40!', { x: clamp(at.x, 190, 610), y: at.y - 210 }, '#FFC93C')
      this.debtText(at, Math.round(debt * 1.4))
      this.setExpression('shock', 0.8, 2)
    })
    // ter damlaları
    for (let i = 0; i < 8; i++) this.schedule(0.9 + i * 0.16, () => {
      const w = this.char.headToWorld({ x: rand(-FACE_W * 0.35, FACE_W * 0.35), y: -FACE_H * 0.3 })
      this.burst(w, 1, 'drop', ['#BDEBFF', '#E8F7FF'], [40, 120], { gravity: 700, size: 6 })
    })
    this.schedule(2.0, () => this.setExpression('shut', 0.8, 2))
  }

  /** Senaryo 3: haciz memuru gelir, karaktere ve eşyalara "HACİZLİ" etiketi yapışır */
  private loanSeizure(at: Vec, debt: number) {
    this.debtText(at, debt)
    const tags: { at: number; pos: () => Vec; rot: number }[] = [
      { at: 0.35, pos: () => this.char.bodyToWorld({ x: 55, y: -215 }), rot: 0.16 },
      { at: 0.85, pos: () => ({ x: 170, y: 820 }), rot: -0.12 },
      { at: 1.3, pos: () => ({ x: 640, y: 830 }), rot: 0.1 },
    ]
    const self: Effect = {
      t: 0, dur: 3.4,
      update: (dt) => { self.t += dt },
      draw: (ctx) => {
        for (const tag of tags) {
          const u = self.t - tag.at
          if (u < 0) continue
          const pos = tag.pos(), pop = u < 0.14 ? easeOutBack(u / 0.14) : 1
          ctx.save(); ctx.globalAlpha = clamp((self.dur - self.t) / 0.4, 0, 1); ctx.translate(pos.x, pos.y); ctx.rotate(tag.rot); ctx.scale(pop, pop)
          drawSeizureTag(ctx)
          ctx.restore()
        }
      },
    }
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift()
    this.effects.push(self)
    for (const tag of tags) this.schedule(tag.at, () => { this.hooks.sound('stamp', 0.8); this.shake(3) })
    this.schedule(1.5, () => this.speak(['Haciz mi?! Masam da mı?!', 'Ayakkabılarım da mı gidiyor?!', 'Annemin halısı o!']))
    this.cry(1.7)
  }

  /** Senaryo 4: borcu görünce bayılır */
  private loanFaint(at: Vec, side: 1 | -1) {
    this.floater('-9.999.999 ₺ BORÇ', { x: clamp(at.x, 190, 610), y: at.y - 150 }, '#FF4B3E')
    this.schedule(0.45, () => {
      const p = this.char.pose
      p.lean.impulse(-side * 2.2); p.headRot.impulse(-side * 6); p.squash.set(0.82); p.headY.impulse(320)
      p.wobble = this.reduced ? 0.35 : 1
      this.stars = { t: 0, life: 2.2 }
      this.setExpression('dizzy', 2.2, 3)
      this.hooks.sound('fall')
      this.shake(8)
    })
    this.schedule(1.6, () => this.speak(['Aklım gitti…', 'Kaç sıfır vardı orada?!', 'Bana su verin…']))
  }

  /** Senaryo 5: cepler boş; cepten güve uçar, son kuruş yere düşer */
  private loanPockets(at: Vec, debt: number) {
    this.debtText(at, debt)
    const self: Effect = {
      t: 0, dur: 3,
      update: (dt) => { self.t += dt },
      draw: (ctx) => {
        const t = self.t, fade = clamp((self.dur - t) / 0.4, 0, 1)
        ctx.save(); ctx.globalAlpha = fade
        // dışarı çıkmış cepler
        for (const s of [-1, 1] as const) {
          const pos = this.char.bodyToWorld({ x: s * 112, y: -30 }), pop = t < 0.2 ? easeOutBack(t / 0.2) : 1
          ctx.save(); ctx.translate(pos.x, pos.y); ctx.scale(pop, pop); ctx.rotate(s * 0.2); drawPocket(ctx); ctx.restore()
        }
        // güve: cepten çıkıp kanat çırparak yükselir
        if (t > 0.3) {
          const u = t - 0.3, start = this.char.bodyToWorld({ x: -112, y: -10 })
          const x = start.x + Math.sin(u * 5) * 40 + u * 60, y = start.y - u * 190
          ctx.save(); ctx.translate(x, y); drawMoth(ctx, Math.sin(u * 40)); ctx.restore()
        }
        ctx.restore()
      },
    }
    if (this.effects.length >= MAX_EFFECTS) this.effects.shift()
    this.effects.push(self)
    // tek kuruş düşer
    this.schedule(0.6, () => {
      const pos = this.char.bodyToWorld({ x: 112, y: -10 })
      this.burst(pos, 1, 'dot', ['#FFC93C'], [60, 120], { gravity: 1400, size: 9, life: 1.2, max: 1.2 })
      this.hooks.sound('cash', 0.4)
    })
    this.schedule(1.4, () => this.speak(['Cüzdanda güve var!', 'Son kuruşum…', 'Cebimde akrep yok, güve var!']))
    this.cry(1.4, 5)
  }

  /** Senaryo balonu */
  private speak(lines: readonly string[], life = 2) { this.bubble = { text: this.char.taped > 0 ? this.muffle() : pick(lines), t: 0, life } }

  /** Ağzı bantlıyken konuşma */
  muffle() { return pick(['Mmmf!', 'Hmmf mmf!', 'Mmm-mmm!', 'Mmmf mmmf!', 'Hmm hmm!']) }

  /** Balık tokadı: ıslak şapırtı, su damlaları ve pullar */
  private fishImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 1.1, 'slipper')
    const p = this.char.pose
    p.headRot.impulse(-side * 12); p.headX.impulse(-side * 1000); p.jaw.impulse(7); p.lean.impulse(-side * 1)
    const local = this.char.toHeadLocal(at)
    const blobs = Array.from({ length: 6 }, () => ({ x: clamp(local.x + rand(-70, 70), -FACE_W * 0.42, FACE_W * 0.42), y: clamp(local.y + rand(-50, 30), -FACE_H * 0.4, FACE_H * 0.3), r: rand(5, 9), drip: 0, speed: rand(30, 70) }))
    this.addDecal({ kind: 'wet', t: 0, life: 3.5, blobs })
    this.setExpression('shut', 0.5, 2)
    this.schedule(0.5, () => this.setExpression('shock', 0.7, 1))
    this.hooks.sound('slap'); this.hooks.sound('splat')
    if (Math.random() < 0.4) this.schedule(0.12, () => this.hooks.sound('yell'))
    this.popText('fish', at)
    this.burst(at, 14, 'drop', ['#5BC0EB', '#9ADCFF', '#E8F7FF'], [250, 650])
    this.burst(at, 8, 'spark', ['#C9E6F0', '#FFFFFF'], [150, 400], { gravity: 500 })
    this.shake(11)
    this.say('fish', 0.6)
  }

  /** Yastık: tüyler uçuşur, karakter gülerek sarsılır (acıtmaz) */
  private pillowImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 0.6)
    const p = this.char.pose
    p.headRot.impulse(-side * 5); p.headX.impulse(-side * 500); p.headSquash.set(0.85); p.lean.impulse(-side * 0.6)
    this.setExpression('laugh', 0.9, 2)
    this.hooks.sound('bonk', 0.5); this.hooks.sound('whoosh')
    this.popText('pillow', at)
    for (let i = 0; i < this.n(20); i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
      const a = rand(0, Math.PI * 2), s = rand(80, 320), life = rand(1.4, 2.2)
      this.particles.push({ x: at.x, y: at.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 120, life, max: life, size: rand(7, 12), color: pick(['#FFFFFF', '#F4F0FF', '#EDE8F7']), gravity: 110, drag: 2.6, shape: 'foam', rot: rand(0, 6), vr: rand(-4, 4) })
    }
    this.shake(4)
    this.say('pillow', 0.6)
  }

  /** Ağzını bantla: önce "konuşarak anlaşalım" diye yalvarır, sonra ağzına çapraz bant yapışır; birkaç saniye "Mmmf!";
   *  sonunda bant cırt diye sökülür ("AAAH!") ve dudak çevresi kızarır */
  private tapeMouth(side: 1 | -1): Effect {
    const IN = 0.75, HOLD = 3.4
    const mouth = () => this.char.headToWorld(this.char.featureLocal(this.char.face.features.mouth))
    this.speak(['Bu oyunda konuşarak anlaşma yok mu?!', 'Dur, konuşarak anlaşalım!', 'Bir dakika, açıklayabilirim!'], 1.2)
    let stuck = false
    this.hooks.sound('whoosh')
    const self: Effect = {
      t: 0, dur: IN,
      update: (dt) => {
        self.t += dt
        if (!stuck && self.t >= IN) {
          stuck = true
          const m = this.char.featureLocal(this.char.face.features.mouth)
          this.char.taped = HOLD
          this.addDecal({ kind: 'tape', t: 0, life: HOLD, blobs: [], x: m.x, y: m.y + 4, rot: rand(-0.08, 0.08) })
          this.strike(mouth(), side, 0.4)
          this.hooks.sound('stamp', 0.6)
          this.setExpression('shock', 1.2, 2)
          this.popText('tape', mouth())
          this.schedule(0.5, () => this.speak(BUBBLES.tape, 1.5))
          this.schedule(1.9, () => this.speak(BUBBLES.tape, 1.3))
          // bant sökülür
          this.schedule(HOLD, () => {
            this.char.taped = 0
            this.decals = this.decals.filter(d => d.kind !== 'tape')
            this.char.impact(mouth(), side, 0.3, 'tape')
            this.hooks.sound('whoosh'); this.hooks.sound('yell')
            this.char.pose.jaw.impulse(12); this.char.pose.headY.impulse(-260)
            this.texts.push({ text: 'CIRRT! AAAH!', x: clamp(mouth().x, 220, 580), y: mouth().y - 120, t: 0, life: 1.1, color: '#FF8FB1', rot: rand(-0.12, 0.12), size: 58 })
            this.setExpression('shut', 0.6, 2)
            this.schedule(0.7, () => this.speak(['Bıyığım da gitti!', 'Ağda gibi oldu!', 'Konuşmak yasak mı?!', 'Bir daha konuşmam, söz!']))
          })
        }
      },
      draw: (ctx) => {
        if (stuck) return
        const u = easeInCubic(Math.min(1, self.t / IN)), m = mouth()
        const x = lerp(m.x + side * 420, m.x, u), y = lerp(m.y - 260, m.y, u)
        ctx.save(); ctx.translate(x, y); ctx.rotate(side * (1 - u) * 2)
        drawTapeRoll(ctx)
        ctx.restore()
      },
    }
    return self
  }

  /** Kuaför şakası: fön makinesi saçı kabartır, sonra renkli sprey saçı boyar; karakter isyan eder */
  private salonPrank(side: 1 | -1): Effect {
    const BLOW = 0.7, SPRAY = 1.15
    const color = pick(['#FF4FB8', '#3DDC84', '#36A9FF', '#B36BFF', '#FF8A00'])
    let sprayed = false
    this.hooks.sound('whoosh')
    const self: Effect = {
      t: 0, dur: SPRAY + 0.5,
      update: (dt) => {
        self.t += dt
        const top = this.char.headToWorld({ x: 0, y: -FACE_H * 0.5 })
        if (self.t < BLOW) {
          this.char.poof = Math.max(this.char.poof, self.t / BLOW)
          if (Math.random() < dt * 25) this.burst({ x: top.x + side * 120, y: top.y + rand(-30, 30) }, 1, 'stream', ['rgba(255,255,255,0.6)'], [300, 500], { gravity: 0, drag: 1, life: 0.3, max: 0.3, size: 4 })
        }
        if (!sprayed && self.t >= SPRAY) {
          sprayed = true
          this.char.dyeHair(color)
          this.hooks.sound('splash', 0.5)
          this.burst(top, 26, 'smoke', [color], [60, 200], { gravity: -40, drag: 1.6, size: 14, life: 1.2, max: 1.2 })
          this.popText('salon', top)
          this.setExpression('shock', 1, 2)
          this.char.pose.brow.impulse(8); this.char.pose.jaw.impulse(9)
          this.hooks.excite(0.6)
          this.say('salon', 1)
        }
      },
      draw: (ctx) => {
        const t = self.t, top = this.char.headToWorld({ x: 0, y: -FACE_H * 0.45 })
        ctx.save()
        if (t < BLOW + 0.1) {
          ctx.translate(top.x + side * 230, top.y + Math.sin(t * 30) * 4); ctx.scale(-side, 1)
          drawHairDryer(ctx)
        } else if (t < SPRAY + 0.35) {
          ctx.translate(top.x + side * 200, top.y - 20); ctx.rotate(side * -0.5)
          drawSprayCan(ctx, color)
        }
        ctx.restore()
      },
    }
    return self
  }

  /** Örümcek şakası: tavandan iple oyuncak örümcek iner; karakter çığlık atıp zıplar */
  private spiderDrop(side: 1 | -1): Effect {
    const DROP = 0.55
    let scared = false
    const x0 = rand(-40, 40)
    const self: Effect = {
      t: 0, dur: 2.2,
      update: (dt) => { self.t += dt; if (!scared && self.t >= DROP) { scared = true; this.spiderScare(side) } },
      draw: (ctx) => {
        const t = self.t, head = this.char.headToWorld({ x: x0, y: -FACE_H * 0.7 })
        // iner, biraz sallanır, sonra yukarı kaçar
        const down = t < DROP ? easeOutBack(t / DROP) : t < 1.5 ? 1 : 1 - easeInCubic(Math.min(1, (t - 1.5) / 0.6))
        const y = lerp(-500, head.y, down), x = head.x + Math.sin(t * 6) * 10
        ctx.save()
        ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2
        ctx.beginPath(); ctx.moveTo(x, -600); ctx.lineTo(x, y - 18); ctx.stroke()
        ctx.translate(x, y); ctx.rotate(Math.sin(t * 6) * 0.15)
        drawSpider(ctx, t)
        ctx.restore()
      },
    }
    return self
  }

  private spiderScare(side: 1 | -1) {
    const p = this.char.pose
    p.y.impulse(-900); p.armL.impulse(12); p.armR.impulse(12); p.jaw.impulse(12); p.headY.impulse(-300); p.lean.impulse(-side * 0.6)
    p.jitter = Math.max(p.jitter, 0.8)
    this.setExpression('googly', 0.9, 2)
    this.schedule(0.9, () => this.setExpression('shock', 0.8, 1))
    this.hooks.sound('yell'); this.schedule(0.35, () => this.hooks.sound('yell', 0.8))
    this.popText('spider', this.char.headCenter())
    this.shake(6)
    this.say('spider', 0.9)
  }

  /** Konfeti topu: yandan parti topu patlar; yüze konfeti yapışır, düdük öter */
  private confettiCannon(target: Vec, side: 1 | -1): Effect {
    const IN = 0.28
    let fired = false
    const base = { x: target.x + side * 300, y: target.y + 120 }
    const ang = Math.atan2(target.y - base.y, target.x - base.x)
    const self: Effect = {
      t: 0, dur: 0.9,
      update: (dt) => {
        self.t += dt
        if (!fired && self.t >= IN) {
          fired = true
          this.hooks.sound('horn'); this.hooks.sound('splat', 0.4)
          for (let i = 0; i < this.n(46); i++) {
            if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
            const a = ang + rand(-0.45, 0.45), s = rand(500, 1100), life = rand(1.1, 1.8)
            this.particles.push({ x: base.x + Math.cos(ang) * 60, y: base.y + Math.sin(ang) * 60, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, size: rand(9, 15), color: pick(CONFETTI), gravity: 700, drag: 2.2, shape: 'confetti', rot: rand(0, 6), vr: rand(-12, 12) })
          }
          const local = this.char.toHeadLocal(target)
          this.addDecal({ kind: 'confetti', t: 0, life: 5, blobs: Array.from({ length: 14 }, () => ({ x: clamp(local.x + rand(-90, 90), -FACE_W * 0.42, FACE_W * 0.42), y: clamp(local.y + rand(-80, 60), -FACE_H * 0.42, FACE_H * 0.35), r: rand(5, 8), drip: 0, speed: rand(0, 18) })) })
          const p = this.char.pose
          p.headX.impulse(-side * 300); p.jaw.impulse(8); p.brow.impulse(6)
          this.setExpression(Math.random() < 0.5 ? 'laugh' : 'shock', 1, 2)
          this.popText('confetti', target)
          this.hooks.excite(0.8)
          this.say('confetti', 0.9)
        }
      },
      draw: (ctx) => {
        const t = self.t, recoil = fired ? Math.max(0, 1 - (t - IN) / 0.2) * 18 : 0
        ctx.save(); ctx.globalAlpha = t > 0.7 ? clamp(1 - (t - 0.7) / 0.2, 0, 1) : 1
        ctx.translate(base.x - Math.cos(ang) * recoil, base.y - Math.sin(ang) * recoil); ctx.rotate(ang)
        drawPartyCannon(ctx)
        ctx.restore()
      },
    }
    return self
  }

  /** Un torbası: kese kâğıdı kafada patlar; yüz bembeyaz, toz bulutu, karakter hapşırır */
  private flourSack(target: Vec, side: 1 | -1): Effect {
    const FLY = 0.38
    const start = { x: 400 + side * 520, y: 200 }
    let hit = false
    this.hooks.sound('whoosh')
    const self: Effect = {
      t: 0, dur: FLY + 0.05,
      update: (dt) => { self.t += dt; if (!hit && self.t >= FLY) { hit = true; this.flourImpact(this.char.headCenter(), side) } },
      draw: (ctx) => {
        if (hit) return
        const u = Math.min(1, self.t / FLY), aim = this.char.headCenter(), ctrl = { x: lerp(start.x, aim.x, 0.5), y: Math.min(start.y, aim.y) - 160 }
        const x = (1 - u) ** 2 * start.x + 2 * (1 - u) * u * ctrl.x + u * u * aim.x, y = (1 - u) ** 2 * start.y + 2 * (1 - u) * u * ctrl.y + u * u * aim.y
        ctx.save(); ctx.translate(x, y); ctx.rotate(-side * u * 5); drawFlourSack(ctx); ctx.restore()
      },
    }
    void target
    return self
  }

  private flourImpact(at: Vec, side: 1 | -1) {
    this.strike(at, side, 0.5)
    this.char.flour = 1
    const p = this.char.pose
    p.headSquash.set(0.86); p.headX.impulse(-side * 300)
    this.setExpression('shut', 1.1, 2)
    this.hooks.sound('poof'); this.hooks.sound('bonk', 0.4)
    this.popText('flour', at)
    for (let i = 0; i < this.n(16); i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift()
      const a = rand(0, Math.PI * 2), s = rand(60, 260), life = rand(1.2, 2)
      this.particles.push({ x: at.x + rand(-40, 40), y: at.y + rand(-40, 40), vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life, max: life, size: rand(18, 30), color: pick(['rgba(255,255,255,0.8)', 'rgba(245,240,230,0.75)']), gravity: -20, drag: 1.8, shape: 'smoke', rot: 0, vr: 0 })
    }
    this.shake(5)
    // hapşırık
    this.schedule(1.1, () => {
      this.hooks.sound('sneeze')
      this.schedule(0.62, () => {
        const q = this.char.pose
        q.headY.impulse(380); q.headRot.impulse(rand(-4, 4)); q.jaw.impulse(10)
        this.texts.push({ text: 'HAPŞUU!', x: this.char.headCenter().x, y: this.char.headCenter().y - 170, t: 0, life: 1, color: '#FFFFFF', rot: rand(-0.15, 0.15), size: 66 })
        this.burst(this.char.headToWorld({ x: 0, y: FACE_H * 0.2 }), 8, 'smoke', ['rgba(255,255,255,0.7)'], [80, 200], { gravity: -30, size: 16, life: 1, max: 1 })
        this.shake(4)
      })
    })
    this.say('flour', 0.7)
  }

  // ── Döngü ─────────────────────────────────────────────────────────────────────
  update(dt: number) {
    this.now += dt
    if (this.later.length) {
      const due = this.later.filter(l => l.at <= this.now)
      this.later = this.later.filter(l => l.at > this.now)
      for (const l of due) l.fn()
    }
    if (this.now >= this.exprUntil && this.char.expression !== 'none') { this.char.expression = 'none'; this.exprPrio = 0 }

    for (const e of this.effects) e.update(dt)
    this.effects = this.effects.filter(e => e.t < e.dur)

    for (const p of this.particles) {
      p.life -= dt
      p.vy += p.gravity * dt
      const d = Math.max(0, 1 - p.drag * dt)
      p.vx *= d; p.vy *= d
      p.x += p.vx * dt; p.y += p.vy * dt
      p.rot += p.vr * dt
      // su akışı hedefe varınca damlaya dönüşür
      if (p.shape === 'stream' && p.life <= 0 && this.particles.length < MAX_PARTICLES - 3 && Math.random() < 0.35) {
        this.burst({ x: p.x, y: p.y }, 2, 'drop', ['#5BC0EB', '#9ADCFF'], [150, 450])
      }
    }
    // yanan banknotlar: alev saçar, bitince küle döner
    for (const p of this.particles) {
      if (p.shape !== 'bill' || p.burnAt === undefined || p.life > p.burnAt) continue
      if (this.particles.length < MAX_PARTICLES - 4 && Math.random() < dt * 22) {
        this.particles.push({ x: p.x + rand(-p.size, p.size), y: p.y, vx: rand(-30, 30), vy: rand(-160, -60), life: 0.45, max: 0.45, size: rand(7, 12), color: pick(['#FFB020', '#FF6A1A', '#FFE066']), gravity: -200, drag: 2, shape: 'flame', rot: 0, vr: 0 })
      }
      if (p.life <= 0) this.burst({ x: p.x, y: p.y }, 3, 'dot', ['#3A3330', '#5C5450', '#2A2422'], [30, 90], { gravity: 260, size: 4, life: 1, max: 1 })
    }
    this.particles = this.particles.filter(p => p.life > 0 && p.y < 1300)

    for (const d of this.decals) {
      d.t += dt
      for (const b of d.blobs) if (b.speed) b.drip = Math.min(d.kind === 'wet' ? 220 : 90, b.drip + b.speed * dt)
    }
    this.decals = this.decals.filter(d => d.t < d.life)
    for (const t of this.texts) t.t += dt
    this.texts = this.texts.filter(t => t.t < t.life)
    for (const f of this.floaters) { f.t += dt; f.y -= 90 * dt }
    this.floaters = this.floaters.filter(f => f.t < f.life)
    if (this.bubble) { this.bubble.t += dt; if (this.bubble.t > this.bubble.life) this.bubble = null }
    if (this.banner) { this.banner.t += dt; if (this.banner.t > this.banner.life) this.banner = null }
    if (this.stars) { this.stars.t += dt; if (this.stars.t > this.stars.life) this.stars = null }
  }

  /** Kafaya yapışık katmanlar (krema, su, yıldızlar) — kafa dönüşümüyle çizilir */
  drawHeadLayer(ctx: CanvasRenderingContext2D, screen: DOMMatrix) {
    if (!this.decals.length && !this.stars) return
    ctx.save()
    ctx.setTransform(screen.multiply(this.char.headMatrix))
    for (const d of this.decals) {
      const fade = clamp((d.life - d.t) / 1.2, 0, 1)
      ctx.globalAlpha = fade
      if (d.kind === 'cream') {
        for (const b of d.blobs) {
          ctx.fillStyle = '#FFFDF6'
          if (b.speed) { ctx.beginPath(); ctx.roundRect(b.x - b.r * 0.6, b.y, b.r * 1.2, b.drip, b.r * 0.6); ctx.fill(); ctx.beginPath(); ctx.arc(b.x, b.y + b.drip, b.r * 0.8, 0, Math.PI * 2); ctx.fill() }
          ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill()
        }
        ctx.fillStyle = 'rgba(214,196,170,0.5)'
        for (const b of d.blobs.slice(0, 5)) { ctx.beginPath(); ctx.arc(b.x + b.r * 0.3, b.y + b.r * 0.3, b.r * 0.45, 0, Math.PI * 2); ctx.fill() }
        const cherry = d.blobs[0]; ctx.fillStyle = '#E3263B'; ctx.beginPath(); ctx.arc(cherry.x, cherry.y - cherry.r * 0.6, 10, 0, Math.PI * 2); ctx.fill()
      } else if (d.kind === 'hand') {
        ctx.save(); ctx.translate(d.x ?? 0, d.y ?? 0); ctx.rotate(d.rot ?? 0)
        ctx.globalAlpha = fade * 0.5; ctx.fillStyle = '#E2304A'
        ctx.beginPath(); ctx.ellipse(0, 6, 30, 34, 0, 0, Math.PI * 2); ctx.fill()
        for (const [fx, h] of [[-24, 40], [-8, 48], [8, 46], [23, 38]] as const) { ctx.beginPath(); ctx.roundRect(fx - 7, -22 - h, 14, h + 6, 7); ctx.fill() }
        ctx.save(); ctx.translate(-30, 14); ctx.rotate(-0.9); ctx.beginPath(); ctx.roundRect(-7, -38, 14, 40, 7); ctx.fill(); ctx.restore()
        ctx.restore()
      } else if (d.kind === 'stamp') {
        const g = d.t < 0.12 ? easeOutBack(d.t / 0.12) : 1
        ctx.save(); ctx.translate(d.x ?? 0, d.y ?? 0); ctx.rotate(d.rot ?? 0); ctx.scale(g, g)
        ctx.globalAlpha = fade * 0.9
        ctx.strokeStyle = '#D7263D'; ctx.lineWidth = 7
        ctx.beginPath(); ctx.roundRect(-120, -38, 240, 76, 10); ctx.stroke()
        ctx.fillStyle = '#D7263D'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.font = `400 32px ${FONT_DISPLAY}`; ctx.fillText('KREDİ ONAY', 0, -8, 222)
        ctx.font = `800 16px ${FONT_BODY}`; ctx.fillText('FAİZ %300 · 120 AY', 0, 22, 222)
        ctx.restore()
      } else if (d.kind === 'tape') {
        // çapraz koli bandı (ağzın üstünde)
        for (const r of [-0.32, 0.32]) {
          ctx.save(); ctx.translate(d.x ?? 0, d.y ?? 0); ctx.rotate(r + (d.rot ?? 0))
          ctx.fillStyle = '#B9BCC2'; ctx.strokeStyle = 'rgba(27,31,59,0.45)'; ctx.lineWidth = 3
          ctx.beginPath(); ctx.roundRect(-95, -20, 190, 40, 4); ctx.fill(); ctx.stroke()
          ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2
          for (let x = -80; x < 90; x += 22) { ctx.beginPath(); ctx.moveTo(x, -16); ctx.lineTo(x + 8, 16); ctx.stroke() }
          ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(-90, -16, 180, 6)
          ctx.restore()
        }
      } else if (d.kind === 'confetti') {
        const colors = CONFETTI
        d.blobs.forEach((b, i) => {
          ctx.save(); ctx.translate(b.x, b.y + b.drip); ctx.rotate(i * 1.7)
          ctx.fillStyle = colors[i % colors.length]; ctx.fillRect(-b.r, -b.r * 0.45, b.r * 2, b.r * 0.9)
          ctx.restore()
        })
      } else if (d.kind === 'bump') {
        const g = d.t < 0.25 ? easeOutBack(d.t / 0.25) : 1, rad = 30 * g
        ctx.save(); ctx.translate(d.x ?? 0, d.y ?? 0); ctx.rotate(d.rot ?? 0)
        ctx.fillStyle = this.char.face.skin; ctx.strokeStyle = 'rgba(0,0,0,0.18)'; ctx.lineWidth = 3
        ctx.beginPath(); ctx.ellipse(0, 0, rad, rad * 1.05, 0, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke()
        ctx.fillStyle = 'rgba(235,80,95,0.45)'; ctx.beginPath(); ctx.ellipse(0, 0, rad * 0.8, rad * 0.8, 0, Math.PI, 0); ctx.fill()
        ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(-rad * 0.35, -rad * 0.6, rad * 0.22, rad * 0.14, -0.5, 0, Math.PI * 2); ctx.fill()
        ctx.restore()
      } else {
        for (const b of d.blobs) {
          const y = b.y + b.drip
          ctx.fillStyle = 'rgba(127,211,255,0.75)'
          ctx.beginPath(); ctx.moveTo(b.x, y - b.r * 2.2); ctx.quadraticCurveTo(b.x + b.r, y, b.x, y + b.r); ctx.quadraticCurveTo(b.x - b.r, y, b.x, y - b.r * 2.2); ctx.fill()
          ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.beginPath(); ctx.arc(b.x - b.r * 0.3, y - b.r * 0.2, b.r * 0.25, 0, Math.PI * 2); ctx.fill()
        }
      }
    }
    ctx.globalAlpha = 1
    if (this.stars) {
      const s = this.stars, a = clamp(Math.min(s.t / 0.2, (s.life - s.t) / 0.4), 0, 1)
      ctx.globalAlpha = a
      for (let i = 0; i < 5; i++) {
        const ang = s.t * 4.2 + (i / 5) * Math.PI * 2
        const x = Math.cos(ang) * 150, y = -FACE_H * 0.62 + Math.sin(ang) * 34
        const depth = 0.75 + Math.sin(ang) * 0.25
        drawStar(ctx, x, y, 22 * depth, '#FFE066', ang * 2)
      }
    }
    ctx.restore()
  }

  /** Dünya katmanı: araç efektleri, parçacıklar, yazılar, balon, puanlar, afiş */
  drawFront(ctx: CanvasRenderingContext2D) {
    for (const e of this.effects) e.draw(ctx)
    for (const p of this.particles) {
      ctx.globalAlpha = p.shape === 'stream' ? 0.85 : clamp(p.life / (p.max * 0.4), 0, 1)
      ctx.fillStyle = p.color
      switch (p.shape) {
        case 'confetti': ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); ctx.restore(); break
        case 'foam': ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.beginPath(); ctx.roundRect(-p.size / 2, -p.size / 2, p.size, p.size, 3); ctx.fill(); ctx.restore(); break
        case 'spark': drawStar(ctx, p.x, p.y, p.size, p.color, p.rot); break
        case 'drop': {
          const a = Math.atan2(p.vy, p.vx)
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a)
          ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.6, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore(); break
        }
        case 'stream': ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); break
        case 'bill': ctx.globalAlpha = 1; drawBill(ctx, p); break
        case 'flame': { const r = p.size * clamp(p.life / p.max, 0.25, 1); ctx.beginPath(); ctx.ellipse(p.x, p.y, r * 0.7, r, 0, 0, Math.PI * 2); ctx.fill(); break }
        case 'smoke': { const r = p.size * (1 + (p.max - p.life) * 1.6); ctx.globalAlpha = clamp(p.life / p.max, 0, 1) * 0.8; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill(); break }
        default: ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill()
      }
    }
    ctx.globalAlpha = 1

    // çizgi film yazıları
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'
    for (const t of this.texts) {
      const u = t.t / t.life
      const s = u < 0.3 ? easeOutBack(u / 0.3) : 1
      ctx.save(); ctx.globalAlpha = clamp((1 - u) / 0.3, 0, 1)
      ctx.translate(t.x, t.y - u * 30); ctx.rotate(t.rot); ctx.scale(s, s)
      ctx.font = `400 ${t.size}px ${FONT_DISPLAY}`
      ctx.lineWidth = 14; ctx.strokeStyle = '#1B1F3B'; ctx.strokeText(t.text, 0, 0)
      ctx.fillStyle = t.color; ctx.fillText(t.text, 0, 0)
      ctx.restore()
    }
    // puan yazıları
    for (const f of this.floaters) {
      ctx.save(); ctx.globalAlpha = clamp(1 - f.t / f.life, 0, 1)
      ctx.font = `800 34px ${FONT_BODY}`
      ctx.lineWidth = 8; ctx.strokeStyle = '#1B1F3B'; ctx.strokeText(f.text, f.x, f.y)
      ctx.fillStyle = f.color; ctx.fillText(f.text, f.x, f.y)
      ctx.restore()
    }
    // konuşma balonu (kafanın sağ üstünde)
    if (this.bubble) this.drawBubble(ctx, this.bubble)
    if (this.banner) {
      const b = this.banner, u = b.t / b.life
      const s = u < 0.15 ? easeOutBack(u / 0.15) : 1
      ctx.font = `400 46px ${FONT_DISPLAY}`
      const w = ctx.measureText(b.text).width + 70
      // telefonda sahnenin kenarları kırpılır: afiş görünen genişliğe sığsın
      const fit = Math.min(1, (this.view.x1 - this.view.x0 - 24) / w)
      ctx.save(); ctx.globalAlpha = clamp((1 - u) / 0.15, 0, 1); ctx.translate((this.view.x0 + this.view.x1) / 2, 150); ctx.scale(s * fit, s * fit); ctx.rotate(-0.04)
      ctx.fillStyle = '#FF4B3E'; ctx.beginPath(); ctx.roundRect(-w / 2, -42, w, 84, 18); ctx.fill()
      ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 6; ctx.stroke()
      ctx.fillStyle = '#FFF4E0'; ctx.fillText(b.text, 0, 3)
      ctx.restore()
    }
  }

  private drawBubble(ctx: CanvasRenderingContext2D, b: Bubble) {
    const anchor = this.char.headToWorld({ x: FACE_W * 0.42, y: -FACE_H * 0.42 })
    const u = b.t / b.life
    const s = u < 0.18 ? easeOutBack(u / 0.18) : 1
    ctx.save()
    ctx.font = `800 30px ${FONT_BODY}`
    const w = Math.min(330, this.view.x1 - this.view.x0 - 24, ctx.measureText(b.text).width + 44), h = 64
    const x = clamp(anchor.x + 40, this.view.x0 + 12, this.view.x1 - 12 - w), y = clamp(anchor.y - 90, 20, 900)
    ctx.globalAlpha = clamp((1 - u) / 0.2, 0, 1)
    ctx.translate(x, y + h); ctx.scale(s, s); ctx.translate(0, -h)
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 5
    ctx.beginPath(); ctx.roundRect(0, 0, w, h, 26); ctx.fill(); ctx.stroke()
    ctx.beginPath(); ctx.moveTo(26, h - 3); ctx.lineTo(10, h + 26); ctx.lineTo(52, h - 3); ctx.closePath(); ctx.fill(); ctx.stroke()
    ctx.fillStyle = '#FFFFFF'; ctx.fillRect(24, h - 8, 30, 8)
    ctx.fillStyle = '#1B1F3B'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
    ctx.fillText(b.text, w / 2, h / 2 + 1, w - 24)
    ctx.restore()
  }
}

/** Tokat eli: avuç bize dönük, parmaklar yukarı (scale(-1, 1) ile aynalanır) */
function drawCartoonHand(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 6; ctx.lineJoin = 'round'
  for (const [fx, h] of [[-33, 70], [-11, 84], [11, 80], [33, 66]] as const) { ctx.beginPath(); ctx.roundRect(fx - 11, 4 - h, 22, h + 10, 11); ctx.fill(); ctx.stroke() }
  ctx.save(); ctx.translate(-46, 40); ctx.rotate(-0.8); ctx.beginPath(); ctx.roundRect(-11, -58, 22, 62, 11); ctx.fill(); ctx.stroke(); ctx.restore()
  ctx.beginPath(); ctx.roundRect(-46, -10, 92, 96, 34); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#E5323B'; ctx.beginPath(); ctx.roundRect(-50, 80, 100, 30, 10); ctx.fill(); ctx.stroke()
}

/** Plastik terlik: taban + üst bant */
function drawSlipper(ctx: CanvasRenderingContext2D, gold = false) {
  ctx.fillStyle = gold ? '#E0A800' : '#2E6FD8'; ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 5
  ctx.beginPath(); ctx.ellipse(0, 0, 84, 34, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = gold ? '#FFE066' : '#5BC0EB'; ctx.beginPath(); ctx.ellipse(-6, 0, 66, 22, 0, 0, Math.PI * 2); ctx.fill()
  if (gold) { ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.beginPath(); ctx.ellipse(-30, -8, 22, 6, -0.2, 0, Math.PI * 2); ctx.fill() }
  ctx.fillStyle = gold ? '#B8860B' : '#FFC93C'; ctx.beginPath(); ctx.roundRect(14, -38, 40, 76, 14); ctx.fill(); ctx.stroke()
}

export function drawStar(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, color: string, rot = 0) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot)
  ctx.fillStyle = color; ctx.strokeStyle = 'rgba(27,31,59,0.55)'; ctx.lineWidth = Math.max(1.5, r * 0.12)
  ctx.beginPath()
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r, a = (i / 10) * Math.PI * 2 - Math.PI / 2
    if (i === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr)
  }
  ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore()
}

/** Demo / boş ekran için rastgele bir araç */
export const randomTool = (): ToolId => pick(['slap', 'punch', 'slipper', 'bat', 'pie', 'water', 'dizzy', 'tickle', 'shock', 'loan'] as const)

/** Kırık çizgili yıldırım: dış parıltı + beyaz çekirdek */
function drawBolt(ctx: CanvasRenderingContext2D, a: Vec, b: Vec, width: number, color: string) {
  const n = 7, dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len
  const pts: Vec[] = [a]
  for (let i = 1; i < n; i++) { const k = i / n, o = rand(-1, 1) * len * 0.12; pts.push({ x: a.x + dx * k + nx * o, y: a.y + dy * k + ny * o }) }
  pts.push(b)
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'
  for (const [w, c, al] of [[width * 2.4, color, 0.35], [width, color, 1], [width * 0.35, '#FFFFFF', 1]] as const) {
    ctx.globalAlpha = al; ctx.strokeStyle = c; ctx.lineWidth = w
    ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.stroke()
  }
  ctx.globalAlpha = 1
}

/** Ahşap saplı dev mühür (taban aşağıda) */
function drawRubberStamp(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 5; ctx.lineJoin = 'round'
  ctx.fillStyle = '#A0632E'; ctx.beginPath(); ctx.ellipse(0, -150, 46, 34, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#C17A3A'; ctx.beginPath(); ctx.roundRect(-18, -128, 36, 80, 10); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#5B6270'; ctx.beginPath(); ctx.roundRect(-110, -54, 220, 34, 8); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#D7263D'; ctx.beginPath(); ctx.roundRect(-104, -22, 208, 22, 6); ctx.fill(); ctx.stroke()
}

/** Banknot; burnAt'ten sonra üstten yanarak kısalır, yanan kenarda alev */
function drawBill(ctx: CanvasRenderingContext2D, p: Particle) {
  const b = p.burnAt !== undefined ? clamp((p.burnAt - p.life) / Math.max(0.01, p.burnAt), 0, 1) : 0
  const w = p.size * 1.9, h = p.size, left = h * (1 - b)
  if (left < 1) return
  ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot)
  const top = h / 2 - left
  ctx.fillStyle = '#7BC47F'; ctx.strokeStyle = '#2F6B3A'; ctx.lineWidth = 2.5
  ctx.beginPath(); ctx.rect(-w / 2, top, w, left); ctx.fill(); ctx.stroke()
  ctx.save(); ctx.beginPath(); ctx.rect(-w / 2, top, w, left); ctx.clip()
  ctx.fillStyle = '#5DA866'; ctx.beginPath(); ctx.ellipse(0, 0, h * 0.42, h * 0.36, 0, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#E8F7E6'; ctx.font = `800 ${Math.round(h * 0.55)}px ${FONT_BODY}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('₺', 0, 1)
  ctx.restore()
  if (b > 0) {
    ctx.fillStyle = '#2A1E18'; ctx.fillRect(-w / 2, top, w, Math.min(left, 4))
    ctx.fillStyle = '#FF8A1F'
    for (let i = 0; i < 4; i++) { const x = -w / 2 + (i + 0.5) * (w / 4), fh = rand(6, 14); ctx.beginPath(); ctx.ellipse(x, top - fh * 0.4, 5, fh * 0.6, 0, 0, Math.PI * 2); ctx.fill() }
    ctx.fillStyle = '#FFE066'
    for (let i = 0; i < 3; i++) { const x = -w / 2 + (i + 0.8) * (w / 3.4); ctx.beginPath(); ctx.ellipse(x, top - 3, 3, 6, 0, 0, Math.PI * 2); ctx.fill() }
  }
  ctx.restore()
}


/** Akıllı telefon; ring ≥ 0 iken titreşim çizgileri ve arayan yazısı */
function drawPhone(ctx: CanvasRenderingContext2D, ring: number) {
  ctx.fillStyle = '#1B1F3B'; ctx.strokeStyle = '#0E1024'; ctx.lineWidth = 4
  ctx.beginPath(); ctx.roundRect(-30, -56, 60, 112, 12); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#E9F1FF'; ctx.beginPath(); ctx.roundRect(-24, -46, 48, 88, 6); ctx.fill()
  ctx.fillStyle = '#1B1F3B'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
  ctx.font = `800 11px ${FONT_BODY}`; ctx.fillText('BANKA', 0, -26)
  ctx.font = `800 9px ${FONT_BODY}`; ctx.fillText('arıyor…', 0, -12)
  ctx.fillStyle = '#2FBF71'; ctx.beginPath(); ctx.arc(-11, 24, 8, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#E5323B'; ctx.beginPath(); ctx.arc(11, 24, 8, 0, Math.PI * 2); ctx.fill()
  if (ring >= 0) {
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 4; ctx.lineCap = 'round'
    const k = (ring * 6) % 1
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      const r = 46 + i * 14 + k * 8
      ctx.beginPath(); ctx.arc(0, 0, r, s > 0 ? -0.5 : Math.PI - 0.5, s > 0 ? 0.5 : Math.PI + 0.5); ctx.stroke()
    }
  }
}

/** Kırmızı "HACİZLİ" etiketi, ipiyle */
function drawSeizureTag(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = '#7A5A3A'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(-58, -6); ctx.quadraticCurveTo(-80, -30, -70, -48); ctx.stroke()
  ctx.fillStyle = '#D7263D'; ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 4
  ctx.beginPath(); ctx.roundRect(-62, -24, 124, 48, 8); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#FFF4E0'; ctx.beginPath(); ctx.arc(-48, 0, 5, 0, Math.PI * 2); ctx.fill()
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `400 22px ${FONT_DISPLAY}`; ctx.fillText('HACİZLİ', 8, 2, 96)
}

/** Dışarı çıkmış, boş cep */
function drawPocket(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#F7F4EC'; ctx.strokeStyle = 'rgba(27,31,59,0.55)'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.moveTo(-26, -10); ctx.lineTo(26, -10); ctx.quadraticCurveTo(30, 34, 0, 44); ctx.quadraticCurveTo(-30, 34, -26, -10); ctx.closePath(); ctx.fill(); ctx.stroke()
  ctx.strokeStyle = 'rgba(27,31,59,0.25)'; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(-18, 2); ctx.quadraticCurveTo(0, 30, 18, 2); ctx.stroke(); ctx.setLineDash([])
}

/** Güve: gövde + çırpan kanatlar (flap −1..1) */
function drawMoth(ctx: CanvasRenderingContext2D, flap: number) {
  ctx.fillStyle = '#B7A88E'; ctx.strokeStyle = 'rgba(27,31,59,0.5)'; ctx.lineWidth = 2
  for (const s of [-1, 1]) {
    ctx.save(); ctx.scale(s, 0.4 + 0.6 * Math.abs(flap))
    ctx.beginPath(); ctx.ellipse(13, -4, 15, 11, -0.3, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
    ctx.restore()
  }
  ctx.fillStyle = '#6E6252'; ctx.beginPath(); ctx.ellipse(0, 0, 4, 11, 0, 0, Math.PI * 2); ctx.fill()
}


/** Balık (tokat yerine): gövde, kuyruk, pullar, göz */
function drawFish(ctx: CanvasRenderingContext2D) {
  ctx.save(); ctx.rotate(-Math.PI / 2)
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 5
  ctx.fillStyle = '#7FA8C9'
  ctx.beginPath(); ctx.moveTo(-70, 0); ctx.lineTo(-118, -36); ctx.lineTo(-108, 0); ctx.lineTo(-118, 36); ctx.closePath(); ctx.fill(); ctx.stroke()
  const g = ctx.createLinearGradient(0, -40, 0, 40)
  g.addColorStop(0, '#5D86A8'); g.addColorStop(0.55, '#B9D3E6'); g.addColorStop(1, '#E8F2F8')
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 86, 40, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.strokeStyle = 'rgba(27,31,59,0.25)'; ctx.lineWidth = 2
  for (let x = -40; x <= 30; x += 18) for (const y of [-12, 8]) { ctx.beginPath(); ctx.arc(x, y, 9, -0.9, 0.9); ctx.stroke() }
  ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.arc(56, -10, 11, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#1B1F3B'; ctx.beginPath(); ctx.arc(59, -10, 5, 0, Math.PI * 2); ctx.fill()
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(82, 10, 8, Math.PI * 0.6, Math.PI * 1.2); ctx.stroke()
  ctx.restore()
}

/** Yastık (sopa yerine): kabarık beyaz yastık, dikiş ve püsküller; len: sallanma kolu */
/** Çizgi film beyzbol sopası: açık renk tahta, sapta bant, yuvarlak uç. Kökü (0,0), uzunluğu len */
function drawBat(ctx: CanvasRenderingContext2D, len: number) {
  const L = len + 10
  ctx.lineJoin = 'round'
  // gövde: sapta ince (r≈11), uca doğru kalınlaşır (r≈34)
  ctx.beginPath()
  ctx.moveTo(-18, -11)
  ctx.lineTo(110, -12)
  ctx.bezierCurveTo(170, -14, 200, -32, L - 36, -34)
  ctx.arc(L - 36, 0, 34, -Math.PI / 2, Math.PI / 2)
  ctx.bezierCurveTo(200, 32, 170, 14, 110, 12)
  ctx.lineTo(-18, 11)
  ctx.closePath()
  const g = ctx.createLinearGradient(0, -34, 0, 34)
  g.addColorStop(0, '#F6D7A0'); g.addColorStop(0.45, '#E2B06A'); g.addColorStop(1, '#B9823F')
  ctx.fillStyle = g; ctx.strokeStyle = '#6B4420'; ctx.lineWidth = 5
  ctx.fill(); ctx.stroke()
  // tahta damarı
  ctx.strokeStyle = 'rgba(107,68,32,0.35)'; ctx.lineWidth = 2.5
  for (const y of [-14, 2, 16]) { ctx.beginPath(); ctx.moveTo(150, y * 0.6); ctx.quadraticCurveTo(220, y * 1.1, L - 40, y); ctx.stroke() }
  // parlama
  ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 6; ctx.lineCap = 'round'
  ctx.beginPath(); ctx.moveTo(140, -9); ctx.quadraticCurveTo(210, -22, L - 50, -24); ctx.stroke()
  // sapta kırmızı bant ve topuz
  ctx.fillStyle = '#D7263D'; ctx.strokeStyle = '#6B1420'; ctx.lineWidth = 3
  ctx.beginPath(); ctx.roundRect(-8, -13, 76, 26, 8); ctx.fill(); ctx.stroke()
  ctx.strokeStyle = 'rgba(255,255,255,0.4)'; ctx.lineWidth = 2
  for (let x = 4; x < 66; x += 12) { ctx.beginPath(); ctx.moveTo(x, -12); ctx.lineTo(x + 8, 12); ctx.stroke() }
  ctx.fillStyle = '#B9823F'; ctx.strokeStyle = '#6B4420'; ctx.lineWidth = 4
  ctx.beginPath(); ctx.ellipse(-22, 0, 9, 18, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
}

function drawPillow(ctx: CanvasRenderingContext2D, len: number) {
  const x0 = 70, w = len - 30, h = 110
  ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = 'rgba(27,31,59,0.55)'; ctx.lineWidth = 4
  ctx.beginPath()
  ctx.moveTo(x0, -h / 2); ctx.quadraticCurveTo(x0 + w / 2, -h / 2 - 16, x0 + w, -h / 2)
  ctx.quadraticCurveTo(x0 + w + 14, 0, x0 + w, h / 2); ctx.quadraticCurveTo(x0 + w / 2, h / 2 + 16, x0, h / 2)
  ctx.quadraticCurveTo(x0 - 14, 0, x0, -h / 2); ctx.closePath(); ctx.fill(); ctx.stroke()
  ctx.strokeStyle = 'rgba(150,140,190,0.6)'; ctx.setLineDash([8, 7]); ctx.lineWidth = 3
  ctx.beginPath(); ctx.roundRect(x0 + 14, -h / 2 + 14, w - 28, h - 28, 18); ctx.stroke(); ctx.setLineDash([])
  ctx.fillStyle = '#C9C0F0'
  for (const [cx, cy] of [[x0, -h / 2], [x0 + w, -h / 2], [x0, h / 2], [x0 + w, h / 2]] as const) { ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill() }
}


/** Oyuncak örümcek: tüylü gövde, 8 bacak (t: bacak kıpırtısı) */
function drawSpider(ctx: CanvasRenderingContext2D, t: number) {
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 5; ctx.lineCap = 'round'
  for (const s of [-1, 1]) for (let i = 0; i < 4; i++) {
    const a = -0.6 + i * 0.4 + Math.sin(t * 14 + i) * 0.12, len = 34
    ctx.beginPath(); ctx.moveTo(0, 0)
    ctx.quadraticCurveTo(s * len * 0.7, -14 + i * 9, s * (len + 8) * Math.cos(a), Math.sin(a) * len + 14)
    ctx.stroke()
  }
  ctx.fillStyle = '#2B2340'; ctx.beginPath(); ctx.ellipse(0, 4, 20, 24, 0, 0, Math.PI * 2); ctx.fill()
  ctx.beginPath(); ctx.arc(0, -18, 13, 0, Math.PI * 2); ctx.fill()
  ctx.fillStyle = '#FFFFFF'
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 6, -20, 5, 0, Math.PI * 2); ctx.fill() }
  ctx.fillStyle = '#1B1F3B'
  for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * 6, -19, 2.4, 0, Math.PI * 2); ctx.fill() }
  ctx.fillStyle = '#E5323B'; ctx.beginPath(); ctx.moveTo(0, -4); ctx.lineTo(7, 8); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill()
}

/** Parti topu (koni): yönü +x */
function drawPartyCannon(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 5
  ctx.fillStyle = '#FF5FA2'
  ctx.beginPath(); ctx.moveTo(-70, -10); ctx.lineTo(40, -38); ctx.lineTo(40, 38); ctx.lineTo(-70, 10); ctx.closePath(); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#FFE066'
  for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.moveTo(-50 + i * 24, -14 - i * 5); ctx.lineTo(-38 + i * 24, -17 - i * 6); ctx.lineTo(-38 + i * 24, 17 + i * 6); ctx.lineTo(-50 + i * 24, 14 + i * 5); ctx.closePath(); ctx.fill() }
  ctx.fillStyle = '#F4F1E8'; ctx.beginPath(); ctx.ellipse(40, 0, 10, 38, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
}

/** Kâğıt un torbası */
function drawFlourSack(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#E9DCC2'; ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 4
  ctx.beginPath(); ctx.moveTo(-34, -40); ctx.lineTo(34, -40); ctx.lineTo(40, 44); ctx.lineTo(-40, 44); ctx.closePath(); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#C9B48E'; ctx.fillRect(-34, -40, 68, 12)
  ctx.fillStyle = '#1B1F3B'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `400 20px ${FONT_DISPLAY}`; ctx.fillText('UN', 0, 10)
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  for (const [x, y] of [[-20, -48], [4, -52], [22, -46]] as const) { ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill() }
}


/** Koli bandı rulosu */
function drawTapeRoll(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 4
  ctx.fillStyle = '#B9BCC2'; ctx.beginPath(); ctx.arc(0, 0, 40, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#E9DCC2'; ctx.beginPath(); ctx.arc(0, 0, 22, 0, Math.PI * 2); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#B9BCC2'; ctx.beginPath(); ctx.moveTo(30, 26); ctx.lineTo(80, 50); ctx.lineTo(74, 66); ctx.lineTo(24, 38); ctx.closePath(); ctx.fill(); ctx.stroke()
}


/** Fön makinesi (ağzı +x yönünde) */
function drawHairDryer(ctx: CanvasRenderingContext2D) {
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 4
  ctx.fillStyle = '#FF7AB6'; ctx.beginPath(); ctx.roundRect(-60, -30, 110, 60, 28); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#3B3355'; ctx.beginPath(); ctx.roundRect(46, -20, 34, 40, 8); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#FF7AB6'; ctx.beginPath(); ctx.roundRect(-30, 20, 28, 70, 10); ctx.fill(); ctx.stroke()
  ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 3
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(92, -14 + i * 14); ctx.lineTo(130, -18 + i * 18); ctx.stroke() }
}

/** Saç boyası spreyi */
function drawSprayCan(ctx: CanvasRenderingContext2D, color: string) {
  ctx.strokeStyle = '#1B1F3B'; ctx.lineWidth = 4
  ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-24, -10, 48, 96, 10); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#E8E8EE'; ctx.beginPath(); ctx.roundRect(-16, -30, 32, 22, 6); ctx.fill(); ctx.stroke()
  ctx.fillStyle = '#FFFFFF'; ctx.fillRect(-16, 20, 32, 30)
  ctx.fillStyle = '#1B1F3B'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `800 12px ${FONT_BODY}`; ctx.fillText('BOYA', 0, 35)
}
