# Davetli (Oturma Planı Uygulaması) — Tasarım

## Amaç
Etkinlikler (gala, konferans, düğün) için masa düzeni kurup misafirleri sürükle-bırak ile
yerleştirmek ve sonucu masa numaralarıyla dışa aktarmak.

## Hedefler
- 5 adımlı akış: Masalar → Misafirler → Filtre → Yerleştir → Dışa aktar
- Sunucu/derleme yok; `index.html` açılınca çalışır, GitHub Pages ile yayınlanabilir
- Veri tarayıcıda (localStorage) tutulur, JSON ile kaydedilip yüklenir

## Hedef olmayanlar
- Çok kullanıcılı/çevrimiçi senkronizasyon, hesap sistemi
- Otomatik "akıllı" yerleştirme (şimdilik elle)

## Yaklaşımlar
1. **Vanilla HTML/CSS/JS + SVG (seçildi):** Node/npm kurulu değil, kurulum gerektirmez, SVG
   plan görüntü olarak (PNG) ve yazdırma (PDF) için doğrudan dışa aktarılır.
2. React/Vite: Node gerektirir, bu proje boyutu için gereksiz.
3. Canvas: SVG'ye göre seçilebilir/sürüklenebilir nesne yönetimi daha zahmetli.

## Tasarım
- **Durum:** `stage`, `tables[{id,no,shape,seats,rot,x,y}]`, `guests[{id,name,title,cat}]`,
  `cats[{id,name,color}]`, `assign{"masaId:koltuk" → misafirId}`.
- **Adım 1:** Sahne boyutu/yazısı; masa ekleme (yuvarlak/dikdörtgen, kişi sayısı, adet),
  numara düzenleme, döndürme, silme; masalar tuvalde sürüklenir.
- **Adım 2:** Ad, unvan, kategori; tek tek, toplu yapıştırma ve CSV içe aktarma.
- **Adım 3:** Arama, kategori çipleri, yerleşme durumu filtresi; kategori yönetimi.
- **Adım 4:** Filtreli liste → koltuğa sürükle. Dolu koltuğa bırakma yer değiştirir/çıkarır,
  koltuğu plan dışına sürüklemek veya çift tıklamak yerleşimi kaldırır. Filtre dışı koltuklar soluk.
- **Adım 5:** PNG plan, yazdır/PDF (plan + masa kartları), CSV (Excel uyumlu, `;`), JSON kaydet/yükle.

## Builder'a bırakılanlar (benim kararlarım)
Koltuk sayısı üst sınırı 24; dikdörtgen masada koltuklar uzun kenarlara yarı yarıya dağılır;
CSV ayracı `;` ve UTF-8 BOM (Türkçe Excel).
