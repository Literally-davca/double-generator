# Double Generator

Moderní, 100% lokální editor pro tvorbu vlastních postřehových karetních her typu **Dobble (Spot It!)** ve světlém rozhraní inspirovaném nativním editorem Open Workspace.

Žádné obrázky se nikam neodesílají — vše běží čistě lokálně (včetně ukládání v IndexedDB a generování PDF/ZIP).

## Hlavní funkce
- **Všech 7 matematicky platných velikostí sady** (konečné projektivní roviny $\mathbb{F}_q$ + živá matematická kontrola všech dvojic karet):
  `3 (7)`, `4 (13)`, `5 (21)`, `6 (31)`, `8 (57)`, `9 (73)`, `10 (91)` symbolů na kartě.
- **Kombinace obsahu:** Obrázky, obrázky s popisky i čistý text v jedné sadě. Nahrávání přidává k existujícím (včetně drag & drop a vložení ze schránky `Ctrl+V`).
- **Interaktivní ořez & nahrazení obrázku:** Kruhový, čtvercový (1:1) i volný výřez s přiblížením, posunem a natočením + dávková aplikace tvaru na vše + 1-klik nahrazení obrázku při zachování popisku.
- **Popisky k obrázkům:** Otáčejí se spolu s obrázkem, nastavitelná velikost, barva, bílý podklad a **odsazení textu od obrázku**.
- **Bezkolizní OBB/SAT packing & plynulé otáčení:** Plně náhodné plynulé úhly `0°–360°` (i režimy `±rozsah`, `45°`, `90°`, `0°`), variace velikostí symbolů, zohlednění obrázku i jeho popisku bez překryvů + přímé přetažení a doladění jednotlivých symbolů přímo na kartě.
- **Velikost zadní strany (motiv i bleed):** Nezávislé ovládání velikosti motivu (`15–120 %` / `cover`) i fyzického přesahu zadní karty (`-5` až `+10 mm`), vzory pozadí, oboustranný duplex (dlouhá/krátká hrana) a kalibrační posun X/Y v mm.
- **4 živé pohledy bez nutnosti exportovat:** *Detail karty (Přední + Zadní)*, *Tiskové archy A4/A3/Letter*, *Mřížka všech karet (se zvýrazněním vybraného symbolu)* a *Zkušební hra*.
- **Export & zálohy:** Tiskové PDF (150/300 DPI, přesné mm, ořezové značky), přímý vícestránkový tisk (`Ctrl+P`), ZIP jednotlivých karet PNG (průhledné/bílé pozadí), PNG tiskových archů, projekt `.dobble` a **čistý JSON preset nastavení** (bez obrázků).

## Spuštění

### 1. Samostatná portable desktopová aplikace (`double-generator.exe` — mimo prohlížeč)
Jediný přenosný soubor `double-generator.exe` (Rust + nativní Windows WebView2, bez instalace a bez konzolového okna). Po dvojkliku otevře vlastní desktopové okno s celou aplikací plně offline.
```powershell
npm run build:portable
```

### 2. Lokální webový server v prohlížeči (`start.cmd`)
Poklepáním na `start.cmd` se nastartuje lokální webový server (`http://127.0.0.1:4173`) a otevře aplikaci v prohlížeči.

### 3. Docker / Docker Compose
```bash
docker compose up -d --build
# Aplikace běží na http://localhost:8080
```

### 4. Vývoj & testy
```bash
npm install
npm test        # 15 unit testů (matematika PG(2,q), OBB/SAT packing, duplex)
npm run dev     # http://127.0.0.1:5173
npm run build   # Produkční build do dist/
```
