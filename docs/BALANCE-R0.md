# Denge ölçümü R0 (2026-11-01)

Araç: `tests/balance.html` (yerel sunucuda aç). Gerçek oyunu bir botla oynatır; sunucusuz, sabit tohumlu, sahte saatli. 1300 savaş 97 saniye sürdü.

Ayarlar:
- `floors=1,3,5,8,10`, `runs=20`.
- Kahraman seviyesi = kat; **ekipman yok** (yalnızca sınıfın kendisi).
- Bot taş hamlesinden önce 2,5 sn düşünür (hız bonusu buna göre).
- Bot önceliği: ult doluysa ult; okul varsa gücü yeten en pahalı büyü; yoksa en iyi taş hamlesi.

## Kazanma oranı

| Sınıf | Kat 1 | Kat 3 | Kat 5 (boss) | Kat 8 | Kat 10 (boss) | Ortalama |
|---|---|---|---|---|---|---|
| Berserker | 100 | 95 | 75 | 90 | 55 | **83** |
| Archer | 100 | 100 | 75 | 95 | 35 | 81 |
| Rogue | 100 | 100 | 70 | 90 | 40 | 80 |
| Alchemist | 100 | 100 | 65 | 100 | 35 | 80 |
| Paladin | 100 | 95 | 80 | 95 | 20 | 78 |
| Druid | 100 | 100 | 60 | 95 | 35 | 78 |
| Stormcaller | 100 | 100 | 65 | 90 | 35 | 78 |
| Necromancer | 100 | 95 | 70 | 75 | 35 | 75 |
| Warrior | 100 | 95 | 60 | 75 | 25 | 71 |
| Mage | 100 | 95 | 50 | 85 | 10 | 68 |
| Mage: Ateş | 100 | 100 | 45 | 85 | 10 | 68 |
| Mage: Buz | 100 | 100 | 55 | 85 | 0 | 68 |
| Mage: Arkan | 100 | 95 | 35 | 60 | 10 | **60** |

## Bulgular

1. **Savaşlar kısa.** Normal katlarda 2-7 oyuncu turu sürüyor; hedef 6-12 tur. Zincirleme eşleşmeler ve 4'lü/5'li çarpanları çok güçlü. R1'de düşman canı ya da çarpanlar ayarlanmalı.
2. **Büyücü en zayıf sınıf** (%68; en iyi sınıf %83, fark 15 puan).
   - Okullar bunu düzeltmiyor: Ateş ve Buz aynı seviyede kalıyor, Arkan daha da kötü.
   - Prototip sayıları yükseltilmeli. Ayrıca Büyücü'nün ult büyümesi (+10/ult) kısa savaşlarda hiç işe yaramıyor.
3. **Bosslar duvar.** Kat 10'da kazanma oranı %0-55. Ekipmansız ölçüldü; ekipmanla ölçmek için simülatöre ekipman seçeneği gerekiyor (R1).
4. **Arkan okulu:**
   - Zaman Bükme pahalı (55) ve bot büyüyü hep en pahalıdan seçiyor; daha akıllı bir bot sonucu değiştirebilir.
   - Mana Kalkanı manayı yiyip saldırıyı geciktiriyor.
   - Öneri: Zaman Bükme 40 mana; Arkan Patlama çarpanı 0,02 → 0,03.

Not: Kat başına 20 savaş var; ±%10'luk farklar gürültü olabilir. Kesin karar için `runs=50` ile çalıştır.

---

# Denge ayarı R1 (2026-11-28, v1.57)

Ayarlar artık `game.js` içindeki tek bir `BALANCE` nesnesinde. Simülatör bunları `?pre=` ile canlı deneyebiliyor, ör. `?pre=BALANCE.enemyHpBase=150`. Simülatörün botu artık hızlı büyüleri de kullanıyor ve sonunda kat ortalamalarını gösteriyor.

## Düşman ve bosslar

| Ayar | Önce | Sonra | Neden |
|---|---|---|---|
| Düşman canı (kat 1) | 50 | 140 | Savaşlar 2-4 tur sürüyordu |
| Kat başına can | +20 | +12 | Geç katlarda can aşırı büyümesin |
| Boss canı | ×1 | ×1,2 | Boss savaşı biraz daha uzun |
| Düşman gücü | ×1 | ×0,55 | Savaş uzadı, her vuruş yumuşadı |
| Kat başına güç artışı | %15 | %12 | Geç katlardaki duvarı yumuşatır |
| Boss gücü | ×1,3 | ×1,0 | Bossun asıl gücü hatasız yapay zekâsı |
| Öfke (canı yarının altına inince) | ×1,3 | ×1,15 | |
| Boss "dikkatsiz" hamle payı | %0 | %60 | Hep en iyi hamleyi bulan boss, ekstra turları peş peşe zincirliyordu |

Co-op düşman canı da artık aynı formülü kullanıyor (+ co-op çarpanı ×1,5).

## Sınıflar

| Sınıf | Değişiklik |
|---|---|
| Büyücü | Kılıç −2 kaldırıldı → +25 Ult Gücü, %5 savuşturma, ult yakması 3 → 4 tur |
| Berserker | Aldığı fazla hasar %25 → %15 |
| Paladin | Hasar azaltma %15 → %10, +3 → +2 İyileşme, ult iyileşmesi 4× → 3× kalp |
| Druid | +4 → +3 İyileşme, ult iyileşmesi 2× → 1,2× kalp, zehir 4 → 3 tur |
| Simyacı | +10 → +8 Kafatası Hasarı |
| Fırtına Çağırıcı | +8 → +6 Enerji |

## Büyü okulları (prototip)
- **Buz:**
  - Buz Mızrağı 0,6 → 0,7U.
  - Dondur 50 → 40 mana.
  - Buz Zırhı 3× → 4× kalkan.
  - Tipi 1,0 → 1,2U.
- **Arkan:**
  - Füzeler 3 × 0,25 → 3 × 0,3U.
  - Patlama 0,02 → 0,03U.
  - Mana Kalkanı artık hızlı.
  - **Zaman Bükme** hızlı oldu: düşman bir sonraki turunu kaybeder. Eskiden turu bitirip ekstra tur veriyordu, yani net etkisi sıfırdı.

## Sonuç (10 savaş × 8 kat × 13 sınıf/okul)

| Kat | Kazanma | Tur | Kalan can |
|---|---|---|---|
| 1 | %100 | 4,7 | %78 |
| 3 | %100 | 5,5-5,9 | %70-72 |
| 5 (boss) | %98-100 | 8,1-8,4 | %69-71 |
| 8 | %93 | 7,1-7,6 | %65-67 |
| 10 (boss) | %70-76 | 9,4-10,2 | %63-64 |
| 13 | %98 | 8,5 | %56-58 |
| 15 (boss) | %65-66 | 10,5 | %53-54 |
| 20 (boss) | %57-58 | 11,1-12,2 | %39-45 |

- Önce: savaşlar 2-9 tur, bosslar %8-58.
- Sınıf farkı %55-69 iken şimdi **%81-91**. Büyü okulları: Ateş %88, Buz %85, Arkan %81.
- Ölçüm ekipmansızdır. Geç bosslardaki %57-66'yı ekipman ve yetenekler yükseltir.
- Sınıf başına 80 savaş var; ±%5'lik farklar gürültü olabilir.
