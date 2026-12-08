# dirav

Kişisel birikim defteri ve canlı döviz ve altın fiyatları tek ekranda.

## Çalıştır

Node.js 24.5 veya üzeriyle `npm start` komutunu çalıştır ve tarayıcıda [Dirav’ı aç](http://localhost:3000/). Ek paket veya API anahtarı gerekmez. Uygulama varsayılan olarak yalnızca yerel bilgisayarda dinler. Bir Codex Cloud önizlemesi için `HOST=0.0.0.0 PORT=3000 npm start` komutuyla başlat.

## Birikimler

Gram altın, dolar, gram gümüş, sterlin ve euro için miktar kaydet. Alış tarihini seçtiğinde Dirav o günün referans fiyatını doldurur. Ödediğin birim alış fiyatını yazarsan hesapta o tutar kullanılır. Geçmiş kurlar [Frankfurter](https://frankfurter.dev/) verilerine dayanır. Altın ve gümüşün ons fiyatları grama çevrilir.

Toplam değer bugünkü alış fiyatlarıyla TL olarak hesaplanır. Kâr veya zarar, kalan birikimin TL değeriyle maliyeti arasındaki farkı ve yüzde değişimini gösterir. Çıkarmalar kalan maliyeti ortalama alış fiyatıyla azaltır. Maliyet bilgisi eksikse yalnızca hesaplanabilen miktar sonucu etkiler ve kısmi hesap olarak işaretlenir. Eski işlemlerin alış bilgisi **Son hareketler** bölümünden tamamlanabilir. Aynı bölümdeki kalem simgesiyle işlemin miktarını düzeltebilir veya işlemi silebilirsin. Bakiye ve kâr/zarar yeniden hesaplanır.

Oturum açmadan kullanılan kayıtlar bu tarayıcıda saklanır. Kullanıcı menüsündeki **Yedekler** bölümünden JSON yedeği indirip başka bir tarayıcıya aktarabilirsin.

Dirav, [Dijital Çakı’nın döviz aracında](https://dogukaska.github.io/doviz/) kullanılan [Harem Altın](https://canlipiyasalar.haremaltin.com/) akışından canlı alış ve satış fiyatlarını alır. [Truncgil Finans](https://finans.truncgil.com/) ek varlıkları ve yedek fiyatları sağlar. Ekranda kullanılan fiyatın kaynağı ve zamanı görülür. Bağlantı kesildiğinde son alınan fiyatlar işaretlenir.

## Hesap ve eşitleme

Kullanıcı menüsünde Dijital Çakı e-postan ve parolanla giriş yapabilir veya üye olabilirsin. **Verileri yenile** bulutu eşitler, **Hesabı düzenle** ortak Dijital Çakı profilini açar. Giriş yaptıktan sonra **Yerel kayıtları hesaba kopyala** seçeneği varsa bu tarayıcıdaki birikimlerini hesabına ekler. Aynı hesapla başka bir cihazdan giriş yaptığında kayıtların eşitlenir. Çevrimdışı yapılan işlemler yerelde saklanır ve bağlantı geri geldiğinde eşitlenir.

Bulut kurulumu için [Dirav SQL dosyasını](supabase/migrations/20261208133000_dirav_ledgers.sql) Dijital Çakı’nın Supabase projesindeki SQL Editor’da çalıştır. Kurulum, Dirav’a ait kayıtları ayrı bir tabloda tutar ve erişimi ilgili hesabın sahibiyle sınırlar. Uygulama aynı projenin herkese açık istemci anahtarını kullanır.

## GitHub Pages ve ana ekran

Kalıcı sürüm [GitHub Pages’te](https://dogukaska.github.io/dirav/) çalışır. iPhone’da Safari’nin Paylaş menüsünden **Ana Ekrana Ekle** seçeneğini kullan. Android’de Chrome menüsündeki **Uygulamayı yükle** veya **Ana ekrana ekle** seçeneğini kullan.

İlk açılıştan sonra uygulama çevrimdışı da açılır. Birikimlerini kaydedebilir ve önceden alınan fiyatları görebilirsin. Cloud önizlemesinden veya başka bir tarayıcıdan geçerken kullanıcı menüsündeki **Yedekler** bölümünden JSON yedeğini yeni adrese içe aktar.

GitHub Pages için `npm run build:pages` ile depo kökündeki yayın dosyalarını yenile ve ilgili değişiklikleri `main` dalına gönder. Statik sürüm piyasa bağlantılarını tarayıcıdan kurar.
