# Sürüm notları

## v1.7.2

- v1.7.1 ana ekran tasarımı geri alındı; önceki özet kartları, halka grafikleri ve ayrı birikim işlem düğmeleri geri geldi.
- Görünüm seçeneği yeniden eklenmedi. Veri güvenliği ve işlevsel geliştirmeler korundu.


## v1.7.1

- Görünüm seçimi kaldırıldı; iki bağımsız ana ekran yeniden düzenlendi.
- Birikim grafiği genel ekranda, dönem seçimleri kompakt düğmelerle.
- Varlık ve kategori dağılımları yatay çubuklara dönüştürüldü; harcama takvimi ve istatistikler korunur.


## v1.7.0

- Hesap bazlı önceki kayıt yedeği, doğrulanmış yedek indirme ve eşitleme çakışmasında iki kopyayı inceleme.
- Birikimler ve Harcamalar bağımsız; kompakt/klasik görünüm tercihi yalnızca bu cihazda.
- Kompakt işlem menüsü, varlık bazında hareket ve gerçekleşen getiri, tarih seçilebilir geçmiş grafik.
- Harcamalarda yıllık karşılaştırma, planlanan ödemeler ve gerçekleşen harcamalar için aylık takvim.
- Hedef tarihleri ve uygulama içi bütçe/ödeme hatırlatmaları, çevrimdışı bilgi, kademeli liste yükleme.
- Eski kayıtlar ve mevcut SQL şeması korunur. Klasik seçeneği görünüm yoğunluğunu değiştirir, yeni özellikleri kaldırmaz.


## v1.0.2

- Eşzamanlı geri almalar aynı hareket kimliğini kullanır.
- Aynı tarih/saatli hareketler tutarlı biçimde birleştirilir; çelişen sıra ve fiyat kayıtları sessizce ezilmez.
- Bir harcamaya birden fazla birikim hareketi bağlanması engellenir.
- Eşzamanlı hedef ayırmalarında yetersiz kalan birikim için uyarı gösterilir.
- CSV aktarımında yön değişiklikleri mükerrer kayıt oluşturmaz; belirsiz sütunlar reddedilir.
- Kaynağın desteklediği ek dövizlerin tarihsel kurları kullanılır; bilinmeyen değerler tahmin edilmez.
- Mevcut kayıt biçimi ve veritabanı şeması korunur. Önceden oluşmuş çakışmalar otomatik silinmez.
