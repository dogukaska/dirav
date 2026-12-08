# dirav

Kişisel birikim defteri ve canlı döviz ve altın fiyatları tek ekranda.

## Çalıştır

Node.js 24.5 veya üzeriyle `npm start` komutunu çalıştır ve tarayıcıda [Dirav’ı aç](http://localhost:3000/). Ek paket veya API anahtarı gerekmez. Uygulama varsayılan olarak yalnızca yerel bilgisayarda dinler. Bir Codex Cloud önizlemesi için `HOST=0.0.0.0 PORT=3000 npm start` komutuyla başlat.

## Birikimler

Gram altın, dolar, gram gümüş, sterlin ve euro için miktar kaydet. Alış tarihini seçtiğinde Dirav o günün referans fiyatını doldurur. Ödediğin birim alış fiyatını yazarsan hesapta o tutar kullanılır. Geçmiş kurlar [Frankfurter](https://frankfurter.dev/) verilerine dayanır. Altın ve gümüşün ons fiyatları grama çevrilir.

Toplam değer bugünkü alış fiyatlarıyla TL olarak hesaplanır. Kâr veya zarar, kalan birikimin TL değeriyle maliyeti arasındaki farkı ve yüzde değişimini gösterir. Çıkarmalar kalan maliyeti ortalama alış fiyatıyla azaltır. Maliyet bilgisi eksikse yalnızca hesaplanabilen miktar sonucu etkiler ve kısmi hesap olarak işaretlenir. Eski işlemlerin alış bilgisi **Son hareketler** bölümünden tamamlanabilir. Aynı bölümdeki kalem simgesiyle işlemin miktarını düzeltebilir veya işlemi silebilirsin. Bakiye ve kâr/zarar yeniden hesaplanır.

Kayıtlar tarayıcının IndexedDB deposunda kalır. GitHub deposu uygulamanın kaynak kodunu tutar. **Kişisel alan** bölümünden JSON yedeği indirilebilir ve başka bir tarayıcıda içe aktarılabilir. İçe aktarma mevcut kayıtlarla birleştirir ve aynı işlemleri ikinci kez eklemez.

Dirav, [Dijital Çakı’nın döviz aracında](https://dogukaska.github.io/doviz/) kullanılan [Harem Altın](https://canlipiyasalar.haremaltin.com/) akışından canlı alış ve satış fiyatlarını alır. [Truncgil Finans](https://finans.truncgil.com/) ek varlıkları ve yedek fiyatları sağlar. Ekranda kullanılan fiyatın kaynağı ve zamanı görülür. Bağlantı kesildiğinde son alınan fiyatlar işaretlenir.

## GitHub Pages ve ana ekran

Kalıcı sürüm [GitHub Pages’te](https://dogukaska.github.io/dirav/) çalışır. iPhone’da Safari’nin Paylaş menüsünden **Ana Ekrana Ekle** seçeneğini kullan. Android’de Chrome menüsündeki **Uygulamayı yükle** veya **Ana ekrana ekle** seçeneğini kullan.

İlk açılıştan sonra uygulama çevrimdışı da açılır. Birikimlerini kaydedebilir ve önceden alınan fiyatları görebilirsin. Cloud önizlemesinden veya başka bir tarayıcıdan geçerken **Kişisel alan** bölümündeki JSON yedeğini yeni adrese içe aktar.

GitHub Pages için `npm run build:pages` ile depo kökündeki yayın dosyalarını yenile ve ilgili değişiklikleri `main` dalına gönder. Statik sürüm piyasa bağlantılarını tarayıcıdan kurar.
