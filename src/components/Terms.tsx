import { useEffect, useRef } from 'react'

/** Kullanım koşulları ve fotoğraf/yasal uyarı penceresi */
export function Terms({ onClose }: { onClose: () => void }) {
  const closeBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    closeBtn.current?.focus({ preventScroll: true })
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onClose])

  return (
    <div className="modal-back" onClick={onClose}>
      <div className="modal terms" role="dialog" aria-modal="true" aria-labelledby="terms-title" onClick={e => e.stopPropagation()}>
        <h2 id="terms-title">Kullanım Koşulları</h2>
        <p className="small-print" style={{ color: '#3a3f66', marginTop: 0 }}>Son güncelleme: Aralık 2026 · Sinirini At, ACAR DEV tarafından hazırlanan bir eğlence oyunudur.</p>

        <h3>1. Oyunun amacı</h3>
        <p>Sinirini At yalnızca eğlence ve mizah amaçlı, çizgi film tarzında bir oyundur. Oyundaki hiçbir hareket gerçek hayatta şiddeti, zorbalığı ya da kimseyi küçük düşürmeyi teşvik etmez ve onaylamaz.</p>

        <h3>2. Hangi fotoğrafları yükleyebilirsin?</h3>
        <ul>
          <li>Yalnızca <b>kendi fotoğrafını</b> ya da fotoğrafındaki kişiden <b>açıkça izin aldığın</b> fotoğrafları yükleyebilirsin.</li>
          <li><b>Ünlülerin, siyasetçilerin, sporcuların, devlet görevlilerinin ve diğer tanınmış kişilerin</b> fotoğraflarını yüklemek yasaktır.</li>
          <li>18 yaşından küçüklerin fotoğraflarını yüklemek yasaktır.</li>
          <li>Bir kişiyi aşağılamak, alay konusu yapmak, taciz etmek ya da itibarını zedelemek amacıyla oyunu kullanmak yasaktır.</li>
        </ul>

        <h3>3. Sorumluluk</h3>
        <ul>
          <li>Yüklenen fotoğrafın ve oyunda oluşturulan görüntülerin <b>tüm sorumluluğu fotoğrafı yükleyen kullanıcıya aittir.</b></li>
          <li>Kişilik hakları, kişisel verilerin korunması, telif hakkı ya da başka bir mevzuata aykırı kullanımdan doğan her türlü hukuki ve cezai sorumluluk kullanıcıya aittir.</li>
          <li>Oluşturulan görüntülerin, sonuç ekranının ya da ekran görüntülerinin başkalarıyla paylaşılmasından doğan sorumluluk paylaşan kişiye aittir.</li>
          <li>Sinirini At ve ACAR DEV; kullanıcıların yüklediği fotoğraflardan, bu fotoğrafların hukuka aykırı kullanımından ve kullanıcıların birbirleriyle paylaştığı içerikten sorumlu tutulamaz.</li>
        </ul>

        <h3>4. Fotoğrafın ve gizlilik</h3>
        <ul>
          <li>Fotoğraf yalnızca senin tarayıcında, kendi cihazında işlenir; sunucularımıza <b>gönderilmez, kaydedilmez ve saklanmaz.</b></li>
          <li>Yüz bulma işlemi de cihazında çalışır. Yeni fotoğraf seçtiğinde ya da ana menüye döndüğünde fotoğraf bellekten silinir.</li>
          <li>Fotoğraf reklam, profil çıkarma ya da başka hiçbir amaçla kullanılmaz.</li>
        </ul>

        <h3>5. Reklamlar</h3>
        <ul>
          <li>Oyun ücretsizdir. Kilitli bir aracı beklemeden açmak istersen, isteğe bağlı olarak kısa bir reklam izleyebilirsin. Reklam izlemek zorunlu değildir.</li>
          <li>Reklamlar Google gibi üçüncü taraf reklam ağları tarafından gösterilir. Bu ağlar reklam göstermek ve ölçmek için çerez ve benzeri teknolojiler kullanabilir; bu verilerin işlenmesinden ilgili reklam ağı sorumludur.</li>
          <li>Yüklediğin fotoğraf reklam ağlarıyla <b>paylaşılmaz.</b></li>
        </ul>

        <h3>6. Değişiklikler ve iletişim</h3>
        <p>Bu koşullar gerektiğinde güncellenebilir; güncel metin her zaman bu sayfadadır. Oyunu kullanarak bu koşulları kabul etmiş sayılırsın. Hukuka aykırı bir kullanım fark edersen bize bildir: <a href="mailto:satis@menuhoop.com">satis@menuhoop.com</a></p>

        <h3>7. Ses kaynakları</h3>
        <p className="small-print" style={{ color: '#3a3f66' }}>Ses efektleri: Kenney ve BigSoundBank (CC0); erkek acı sesleri: Michel Baradari, OpenGameArt (CC-BY 3.0); kadın sesleri: OpenGameArt (CC0); kadın ağlaması: JeanMyna_VA, OpenGameArt (CC-BY 3.0); ortam sesleri: BigSoundBank ve OpenGameArt (CC0). Ayrıntılar: <a href="sfx/KAYNAKLAR.md" target="_blank" rel="noreferrer">KAYNAKLAR.md</a></p>

        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button ref={closeBtn} className="btn" onClick={onClose}>Anladım</button>
        </div>
      </div>
    </div>
  )
}
