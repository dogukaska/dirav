# dirav

Kişisel birikim defteri, hedef takibi ve güncel piyasa fiyatları.

## Aç ve kullan

Telefonunda veya bilgisayarında [Dirav’ın GitHub Pages sürümünü aç](https://dogukaska.github.io/dirav/).

- iPhone’da Safari’nin **Paylaş** menüsünden **Ana Ekrana Ekle** seçeneğini kullan.
- Android’de Chrome menüsünden **Uygulamayı yükle** veya **Ana ekrana ekle** seçeneğini kullan.

İlk açılıştan sonra Dirav çevrimdışı da açılır. Birikimlerini kaydedebilir ve önceden alınan fiyatları görebilirsin.
Eski arayüz görünüyorsa [güncelleme bağlantısını aç](https://dogukaska.github.io/dirav/yenile.html). Bu sayfa uygulamanın güncel dosyalarını yükleyip Dirav’a döner.

Dirav bu cihazda son kullandığın bölümü (Harcamalarım veya Birikimlerim) hatırlar. İlk açılışta Birikimlerim görünür.

### Abonelik takvimi

**Harcamalarım → Abonelikler** bölümünde abonelik adını, tutarı, ilk ödeme tarihini ve sıklığı gir. Desteklenen adların logosu yazarken görünür. Diğer adlar için ilk harf kullanılır. Logolar uygulamayla birlikte gelir.

- Takvimde bir simgeye dokunarak o günün tüm vadelerini görebilirsin. Ay adına dokununca bu aya dönersin.
- İleri gitmek için takvimi yukarı, önceki aya dönmek için aşağı kaydır. Ay adının yanındaki okları da kullanabilirsin.
- Dirav, ilk ödeme tarihinden itibaren vadesi gelen ödemeleri harcamalara otomatik kaydeder. Uygulama kapalıyken geçen vadeler bir sonraki açılışta kendi tarihlerine işlenir. Bankadan para çekilmez.
- Aboneliğe dokunarak bilgilerini düzenleyebilir veya aboneliği iptal edebilirsin. Geçmiş ödemeler korunur. Harcamalar listesinden bir ödemeyi silersen o dönem tekrar eklenmez.
- Aylık planlarda **Her ay yenilensin**, yıllık planlarda **Her yıl yenilensin** varsayılandır. **Tek seferlik** yalnızca seçilen tarihte kaydedilir. Yıllık ücretin tamamı ödeme ayına yazılır.
- Ödeme listesi ve ay toplamı yalnızca gider olarak kaydedilen abonelikleri içerir. Gelecek tarihli aboneliği düzenlemek için takvimdeki simgesine dokun. Gün seçimi ve sayfalama toplamı değiştirmez. Ödenen abonelikler diğer harcamalarla birlikte Genel sekmesine yansır.
- Aynı ad, tutar ve ödeme düzenine sahip iki abonelikte **Olası tekrar** uyarısını görebilirsin. Kaydı açıp **Yinelenen aboneliği incele** ile silinecek çift ödemelerin sayısını ve toplamını kontrol et. Yalnızca aynı hesabın iki kopyasıysa onayla. Farklı tutarlı veya iade içeren kayıtlar korunur.

## Bilgisayarda çalıştır

Node.js 24.5 veya üzeri yeterli. Ek paket kurman veya API anahtarı alman gerekmez.

```sh
git clone https://github.com/dogukaska/dirav.git
cd dirav
npm start
```

Sunucu çalışırken tarayıcıda [http://127.0.0.1:3000/](http://127.0.0.1:3000/) adresini aç. Durdurmak için terminalde `Ctrl+C` tuşlarına bas.

Codex Cloud önizlemesi için sunucuyu `HOST=0.0.0.0 PORT=3000 npm start` komutuyla başlat ve 3000 numaralı portu önizle.

## Birikimler

Türk lirası, gram altın, dolar, gram gümüş, sterlin, euro, Bitcoin ve Ethereum için miktar kaydedebilirsin. Bir alış tarihi seçtiğinde Dirav, veri varsa o güne ait referans fiyatı doldurur. Ödediğin birim alış fiyatını yazarsan hesapta o tutar kullanılır. Geçmiş kurlar Frankfurter’dan gelir. Altın ve gümüşün ons fiyatları grama çevrilir. Geçmiş kripto fiyatı, İstanbul saatiyle günün ilk saatindeki Coinbase açılış fiyatı ve o gün için bulunan USD/TL kuru üzerinden hesaplanır. [Frankfurter](https://frankfurter.dev/) · [Coinbase](https://exchange.coinbase.com/)

**Genel** sekmesinde toplam birikimin, varlık dağılımın ve piyasa fiyatları yer alır. Dağılımda bir döviz seçtiğinde elindeki miktarı kendi para biriminde görürsün. Dağılım yüzdeleri portföy değerinden hesaplanır. Kullanıcı menüsündeki **Ana para birimi** ayarı toplamı ve varlık değerlerini TL, USD, EUR veya GBP cinsinden gösterir. İlk seçim TL’dir. Seçimin tarayıcıda hatırlanır. **Hareketler** sekmesinde kayıtlarını arayabilir, filtreleyebilir ve düzenleyebilirsin. Listenin üstündeki **Birikim grafiği** düğmesi grafiği ve dönem özetini açar.

**Hedefler** sekmesinde **Hedef belirle** düğmesiyle kategorini seç. **Genel** hedef tüm portföyü izler. Araba, Tatil, Ev, Eğitim ve Acil durum hedefleri kategorinin adını alır. Kendi hedef adını yazmak için **Diğer** seçeneğini seç. Para eklerken bir hedef seçebilir veya varlıklarından sonradan pay ayırabilirsin. Ayırma ve hedefler arası aktarım toplam birikimi korur. **Hedeften harca**, hedef tutarını ve toplam birikimi azaltan bir çıkarma kaydı oluşturur. Hedefe ulaşınca harcamayı sen başlatırsın. **Tamamla**, hedefi kapatıp kalan varlıkları serbest birikime aktarır.

**Birikim grafiği**, son 30 gün, 90 gün veya 1 yıl için piyasa değerini ve tahmini net eklenen tutarı TL veya USD cinsinden gösterir. Dönem özeti de grafikteki para birimini kullanır. Bir tarihe dokunarak veya kaydırıcıyı kullanarak o günün tutarlarına bakabilirsin. Net tutarda kayıtlı alış fiyatı ve komisyon sonrası satış tutarı kullanılır. USD görünümünde kayıtlı TL tutarları işlem gününün kuruyla çevrilir. Alış veya satış fiyatı girilmemişse ilgili tarihin referans fiyatı kullanılır. Gerekli fiyatlar eksikse grafikte boşluk görünür. Geçmiş döviz ve metal fiyatları Frankfurter’dan, kripto kapanışları Coinbase’den gelir.

Kâr veya zarar, kalan birikimin TL değeriyle maliyeti arasındaki farkı ve yüzde değişimini gösterir. Çıkarmalar kalan maliyeti ortalama alış fiyatıyla azaltır. Eksik maliyet verileri kısmi hesap olarak işaretlenir. **Son hareketler** bölümünde işlemler kayıt gününe göre gruplanır. İşlemin adına dokunarak alış ayrıntılarını, kalem simgesine dokunarak miktar düzenleme ve silme seçeneklerini açabilirsin. Sildiğin işlemi, bildirimdeki **Geri al** düğmesiyle 12 saniye içinde geri getirebilirsin.

Oturum açmadan kullanılan kayıtlar bu tarayıcıda saklanır. Kullanıcı menüsündeki **Yedekler** bölümünden JSON yedeği indirip başka bir tarayıcıya aktarabilirsin.

## Harcamalarım

Üstteki oklu **Harcamalarım** düğmesi harcama ekranını açar. Aynı düğme **Birikimlerim** olarak görünür ve birikim ekranına döndürür. Harcama ve abonelik tutarları TL olarak kaydedilir. **Genel** sekmesindeki halka grafikte bir dilimi seçerek o kategorinin tutarını ve bu ayki toplam içindeki payını görebilirsin. Kategori karşılaştırması bu ayı geçen ayın aynı tarih aralığıyla karşılaştırır. Karşılaştırma listesindeki bir kategoriye dokunarak ilgili kayıtları açabilir, **Harcamalar** sekmesinde aya veya kategoriye göre filtreleyebilirsin.

**Abonelikler** sekmesinde aylık veya yıllık bir ödeme tanımla. Ödeme günleri İstanbul saatine göre hesaplanır. **Hedeften harca** formundaki **Harcamalarım’a kaydet** seçeneğiyle gerçek TL tutarını ve kategorisini de girebilirsin. İki kayıt birlikte oluşturulur. Birikim hareketini silersen bağlı harcama görünümden kalkar ve işlemi geri aldığında yeniden görünür.

Harcama eklerken isteğe bağlı **Birikimlerimden harca** alanından serbest birikimi veya bir hedefi seçebilirsin. TL birikiminde girdiğin harcama tutarı düşülür. Diğer varlıklarda düşülecek miktarı kendi birimiyle girersin. Harcamalarım’da bağlı harcamayı düzenleyerek birikim hareketini de güncelleyebilirsin. Harcama tarihi düzenlenebilir, birikim hareketinin kayıt zamanı korunur. Silme düşülen varlığı birikime geri ekler. **Geri al**, harcamayı ve birikim hareketini birlikte geri getirir. Bakiye yetersizse iki kayıt da korunur.

**Kategori bütçeleri** her ay aynı TL sınırını izler. Bu ay harcanan, kalan veya aşılan tutarı aynı satırda görebilirsin. Harcamalar, abonelikler ve kategori bütçeleri aynı hesapla eşitlenir ve JSON yedeğine dahildir.

İade geldiğinde ilgili harcamayı düzenle ve **İade kaydı** bölümüne tutarı ve tarihi gir. İade, gerçekleştiği ayda aynı kategorinin net harcamasından düşülür. Birikim bakiyesi ayrıca kaydedilir. Yaklaşan ödemeler Abonelikler sekmesindedir.

**Harcamalar → CSV içe aktar** bölümünde Tarih ve Tutar sütunları olan TL dosyasını seç. Açıklama, Kategori ve Tür sütunları isteğe bağlıdır. Tür sütununda gelir veya iade olarak işaretlenen satırlar atlanır. Yönü belirtilmemiş artı tutarlar varsa önce harcama yönünü seç. Önizlemede istemediğin satırların işaretini kaldırabilir ve kategorileri değiştirebilirsin. Aynı dosya tekrar açıldığında kayıtlı satırlar atlanır. Son aktarımı bildirimdeki **Geri al** düğmesiyle 12 saniye içinde geri alabilirsin.

## Excel ve CSV

Kullanıcı menüsünden **Yedekler → CSV indir** seçeneğiyle hareketlerini Excel’de açılabilecek bir dosya olarak indir. Excel’de hazırladığın hareketleri aktarmak için **Örnek CSV indir** seçeneğiyle şablonu al, doldur ve CSV olarak kaydet. **CSV içe aktar** ile dosyayı seçtikten sonra önizlemedeki işlemleri onayla.

Şablonda `tarih`, `varlik`, `islem` ve `miktar` sütunları zorunlu. `birim_fiyat_tl` ve `not` isteğe bağlı. Tarihi `YYYY-AA-GG` veya `GG.AA.YYYY` biçiminde ve işlemi `Ekle` veya `Çıkar` olarak yaz. Birim alış fiyatı yalnızca ekleme satırlarında kullanılır. Aynı CSV’yi tekrar yüklediğinde kaydedilmiş işlemler atlanır. Hedef dahil Dirav kayıtlarının tamamını taşımak için JSON yedeğini kullan.

Döviz ve metal fiyatlarında Harem Altın önceliklidir. Bağlantı kesilirse veya fiyat güncelliğini kaybederse USD/TL dahil yedek kurlar Truncgil Finans’tan alınır. Bitcoin ve Ethereum için Binance’in doğrudan TL alış ve satış akışı önceliklidir. Akış kesilirse Coinbase’in dolar fiyatları canlı USD/TL kuruyla çevrilir veya Binance’in TL fiyatları sorgulanır. Canlı akış olmadığında yedek fiyatlar 15 saniyede bir kontrol edilir. Kaynakların kendi yayımlama sıklığı değişebilir. Piyasa durumu yalnızca tabloda gösterilen yedi TL fiyatına göre belirlenir. Güncel olmayan varlıklar kaynakların yanında belirtilir.

[Harem Altın](https://canlipiyasalar.haremaltin.com/) · [Truncgil Finans](https://finans.truncgil.com/) · [Coinbase](https://exchange.coinbase.com/) · [Binance](https://www.binance.com/tr/markets)

## Görünüm ve güvenli kayıtlar

Birikimler ve Harcamalar bağımsız ekranlardır; önceki yerleşim korunur. Birikim hareketleri ve harcama listesi onar kayda bölünür. Abonelikler ödeme günü geldiğinde harcama takvimine eklenir. Hatırlatmalar uygulama içindedir; işletim sistemi push bildirimi değildir.

Her başarılı veri değişikliğinden önceki doğrulanabilen kayıt, aynı cihazda ve hesap kapsamında otomatik yedek olarak saklanır. Kullanıcı menüsündeki Yedekler'den indirilebilir. Bu yedek bir önceki kopyadır; cihaz kaybına karşı düzenli JSON yedeği de indir. Eşitleme çatışması otomatik çözülmez; kullanıcı menüsünden iki kopya indirilebilir. Eski istemcilerin yeni hedef tarihini koruması için kullanılan tüm cihazları güncelle.

## Hesap ve eşitleme

Kullanıcı menüsünde Dijital Çakı e-postan ve parolanla giriş yapabilir veya üye olabilirsin. Aynı hesapla başka bir cihazdan giriş yaptığında birikimlerin, hedeflerin ve hedefler için ayırdığın tutarlar eşitlenir. Kullanıcı menüsündeki **Yenile** sayfayı yeniden yükler, **Hesabı düzenle** profilini açar. **Yerel kayıtları hesaba kopyala** seçeneği bu tarayıcıdaki misafir kayıtlarını hesabına taşır.

Dirav’ı kendi Supabase projenle kuruyorsan istemci ayarlarını `public/cloud-config.js` dosyasında güncelle ve SQL dosyasını projenin SQL Editor ekranında çalıştır. Kurulum, her hesabın yalnızca kendi kayıtlarına erişebildiği tabloyu oluşturur. [Dirav SQL dosyası](supabase/migrations/20261208133000_dirav_ledgers.sql)

## GitHub Pages’te yayımla

```sh
npm run build:pages
git add index.html manifest.webmanifest sw.js public/
git commit -m "Update Dirav"
git push origin main
```

GitHub Pages’in kaynak dalı `main`, yayın klasörü `/ (root)` olmalı. Yayımlanan sürüm piyasa bağlantılarını tarayıcıdan kurar.

## İşlevsel araçlar (v1.8.0)

İki ana ekranın yerleşimi değişmedi. v1.8.1 ile Birikimler → Hareketler → İşlem araçları kaldırıldı. Toplam birikim kartındaki açılır varlık özeti miktarı, eldeki kâr/zararı ve hesap eksikliği uyarılarını gösterir. Geçmiş tarihli yeni hareketler serbest birikime kaydedilir.

**Harcamalar** sekmesindeki **İşlemler** görünümünde ay ve kategori seçebilir, büyüteçle arama yapabilir ve bir satıra dokunarak kaydı düzenleyebilirsin. **Raporlar** bugüne kadarki verileri gösterir. Kategori çubuklarından ilgili işlemlere, yıllık grafikte bir aya dokunarak iki yılın o aya ait tutarlarına ulaşabilirsin. Yıllık raporda **Aylık tutarlar** iki yılı çizgilerle karşılaştırır. **Yıllık fark** geçen yılın aynı ayına göre harcama artışını turuncu, azalışını yeşil çizgiyle gösterir. İki yıldan birinde kayıt olmayan aylar boş bırakılır. **Takvim** görünümünde koyu günler daha yüksek net harcamayı gösterir. Güne dokunarak işlem listesini süzebilirsin.

Harcamalar → İşlemler → Harcama araçları mükerrer adaylarını gösterir ve filtrelenen kayıtların kategorisini onayla değiştirir. Harcama analizindeki tahminler kaydedilmiş işlemlere dayanır; kayıt olmayan günlerin gerçekten harcamasız olduğunu varsaymaz. Ödeme yöntemi isteğe bağlıdır; taksitli plan aylık abonelik formundan oluşturulur ve taksitler vadelerinde kaydedilir. Yeni bağımsız harcama iki kategoriye bölünebilir. Abonelik fiyat değişiklikleri ve kayıtlı ödeme geçmişi izlenir.

Yedekler → Güvenlik ve geçmiş: hesap bazlı son yedi günün cihaz yedeklerini ve son 50 değişiklik grubunu incele. Şifreli JSON yedeği AES-GCM ile parola kullanır; parola kaydedilmez, kaybedilirse yedek açılamaz. Oturum PIN kilidi yeniden yüklemede sona erer; tarayıcı deposunu korumaz. Geri alma yalnızca desteklenen işlemler için, mevcut oturumda ve kayıt değişmemişse geçerlidir. CSV dosyaları Excel'de açılabilir. Çakışma ekranı farklı kayıtları karşılaştırır, doğrudan kayıt ezmez. Yeni isteğe bağlı kayıt alanlarını korumak için tüm cihazları güncelle.

### Abonelik logoları

Dirav, hizmet adını cihazdaki simgelerle eşleştirir. Logo aramak için adları dış servislere göndermez. Eşleşme yoksa ilk harfi gösterir. Duolingo simgesi [resmî site](https://www.duolingo.com/) üzerinden alınmıştır. Ek simgeler [Simple Icons v16.41.0](https://github.com/simple-icons/simple-icons/tree/16.41.0) koleksiyonundan gelir (CC0). Markalar ilgili sahiplerine aittir. Antigravity simgesi [Google](https://antigravity.google/assets/image/antigravity-logo.png) kaynağından alınmıştır.
