# Sürüm notları

## v1.0.2

- Eşzamanlı geri almalar aynı hareket kimliğini kullanır.
- Aynı tarih/saatli hareketler tutarlı biçimde birleştirilir; çelişen sıra ve fiyat kayıtları sessizce ezilmez.
- Bir harcamaya birden fazla birikim hareketi bağlanması engellenir.
- Eşzamanlı hedef ayırmalarında yetersiz kalan birikim için uyarı gösterilir.
- CSV aktarımında yön değişiklikleri mükerrer kayıt oluşturmaz; belirsiz sütunlar reddedilir.
- Kaynağın desteklediği ek dövizlerin tarihsel kurları kullanılır; bilinmeyen değerler tahmin edilmez.
- Mevcut kayıt biçimi ve veritabanı şeması korunur. Önceden oluşmuş çakışmalar otomatik silinmez.
