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

### 3. Docker / Docker Compose (včetně MCP rozcestníku pro AI)
```bash
docker compose up -d --build
# Aplikace běží na http://localhost:8080
# MCP endpointy: http://localhost:8080/mcp (Streamable HTTP) a /sse (legacy SSE)
```
V Docker verzi se v horní liště editoru automaticky zobrazí tlačítko **Vystavit na MCP**:
- Kliknutím se projekt propojí s Docker serverem přes WebSocket a vygeneruje se jedinečný **6místný PIN** + hotový **prvotní prompt pro AI**.
- Bez PINu AI nevidí žádné cizí projekty; data leží pouze v **RAM** serveru (po zavření záložky automaticky vyprší po 15 minutách přes `MCP_SESSION_TTL_MINUTES=15`, po kliknutí na *Ukončit vystavení* se smažou okamžitě).
- AI může karty prohlížet jako reálné PNG náhledy (`render_card_preview`), upravovat nastavení/symboly/zadní stranu, generovat vlastní SVG ikony nebo stahovat obrázky z veřejných HTTPS URL (s SSRF ochranou), přepínat režim *Čtení i úpravy / Pouze čtení*, vše vracet přes `Ctrl+Z` a exportovat dočasné odkazy na PDF/ZIP.
- V samostatné portable `double-generator.exe` zůstává MCP tlačítko automaticky skryté.

### 4. Vývoj & testy
```bash
npm install
npm test          # unit testy (matematika, packing, duplex) + end-to-end MCP bridge testy
npm run dev       # http://127.0.0.1:5173
npm run build     # Produkční web build do dist/
npm run build:server && npm run start:server  # Lokální spuštění Docker/MCP serveru na :8080
```
