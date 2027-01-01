# Davetli: Oturma Planı

**Düğün, gala ve toplantılar için oturma planını telefondan kurun.** Masaları yerleştirin, misafirleri koltuklara oturtun, planı yazdırın. Kurulum ve hesap gerekmez; misafir listesi yalnız kendi tarayıcınızda kalır.

## Hemen kullan

- **[▶ Tarayıcıda dene](https://latif07.github.io/davetli/)**

<img src="docs/ekran.jpg" alt="Davetli ana ekranı" width="300">

## Kullanım
`index.html` dosyasını tarayıcıda açmanız yeterli. Veriler tarayıcıda (localStorage) saklanır.

1. **Masalar** – sahne, yuvarlak/dikdörtgen masalar, kişi sayısı, masa numaraları
2. **Misafirler** – ad, unvan, kategori; tek tek, toplu yapıştırma veya CSV
3. **Filtre** – arama, kategori (siyasetçi, akademisyen…) ve durum filtresi
4. **Yerleştir** – misafire, sonra koltuğa dokunun (ya da sürükleyin); çift dokunma masadan çıkarır
5. **Dışa aktar** – PNG (telefonda paylaşım menüsü açılır), yazdır/PDF, kapı listesi (ada göre, masa numarasıyla), CSV (Excel), JSON kaydet/yükle

Hazır salon düzenleri (düğün, gala, kır düğünü, nişan/kına, U toplantı, sıralı ziyafet) tek dokunuşla kurulur.

Masa şekilleri: yuvarlak, kare, dikdörtgen, oval, yarım ay, ziyafet. Şekli panelden plana sürükleyin; masalar üst üste binemez; zoom için +/−, Ctrl+tekerlek.

## Testler
`npm ci && npx playwright install chromium && npm test` (tarayıcı testleri; satır kapsamı %90'ın altındaysa başarısız olur).

## Yayınlama
GitHub → Settings → Pages → Branch `main` / root.

## Diğer uygulamalarımız

| Uygulama | Ne işe yarar? | Bağlantı |
|---|---|---|
| **Kur'an Yolum** | Kur'an okumayı ve tecvidi adım adım öğretir | [Tarayıcıda dene](https://latif07.github.io/tecvid-ogren/) · [Android APK](https://github.com/Latif07/tecvid-ogren/releases/latest/download/tecvid-ogren.apk) |
| **Siyer Yolum** | Peygamberimizin hayatı ve dört halife dönemi | [Tarayıcıda dene](https://latif07.github.io/siyer-yolum/) · [Android APK](https://github.com/Latif07/siyer-yolum/releases/latest/download/siyer-yolum.apk) |
| **Poster Hazırlayıcı** | Etkinlik posterleri dakikalar içinde | [Tarayıcıda dene](https://latif07.github.io/GeneratePoster/) |
| **Emoji Dedektif** | Çocuklar için emoji bulmaca oyunu | [Tarayıcıda dene](https://latif07.github.io/emoji-dedektif/) |

Bütün çalışmalar: [LT Digital](https://ltdigital.pages.dev)
