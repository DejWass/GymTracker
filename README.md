# GymTracker

Instalovatelná webová aplikace (PWA) na zápis tréninků pro uzavřenou skupinu. České rozhraní,
plán A/B/C, zápis i bez připojení, historie, progres a soukromé skupiny na pozvánku.

- Specifikace: [`docs/SPEC.md`](docs/SPEC.md)
- Rozhodnutí a odchylky od specifikace: [`docs/DECISIONS.md`](docs/DECISIONS.md)
- Pravidla vývoje: [`CLAUDE.md`](CLAUDE.md)

Stack: React, TypeScript, Vite, Tailwind, Dexie (IndexedDB), Supabase (PostgreSQL, Auth),
vite-plugin-pwa. Vše v rámci bezplatných tarifů.

## Lokální vývoj

Potřebuješ Node 22+ a běžící Docker.

```bash
npm install
npm run db:start    # lokální Supabase, při startu aplikuje migrace
npm run env:local   # zapíše .env.local s adresou a veřejným klíčem lokálního stacku
npm run dev
```

Kontroly:

```bash
npm run lint && npm run typecheck && npm test   # statické kontroly a unit testy
npm run test:db     # RLS / RPC testy se skutečnými přihlášenými uživateli
npm run test:e2e    # Playwright; potřebuje běžící lokální Supabase (staví i produkční build)
npm run build
```

Databáze:

```bash
npm run db:reset    # znovu vytvoří lokální databázi z migrací
npm run db:types    # po změně schématu přegeneruje src/lib/database.types.ts
npm run db:stop
```

Výchozí plán se upravuje v `supabase/default-plan.json`, potom `npm run db:seed-sql`.
ID cviků se nesmí měnit: visí na nich historie.

### Stroje a jejich cviky z tabulky

Seznam strojů jde nahrát hromadně z CSV (stačí export z Excelu nebo Google Sheets, oddělovač středník,
čárka i tabulátor). Šablona je `docs/import/stroje-sablona.csv`, seznam cviků k odkazování
`docs/import/cviky.csv`.

| Sloupec | Povinný | Co v něm je |
|---|---|---|
| `stroj` | ano | název stroje, nejvýš 80 znaků, v tabulce jen jednou |
| `vyrobce` | ne | výrobce |
| `poznamka` | ne | cokoli k rozlišení, třeba „u okna" |
| `cviky` | ne | cviky, na které stroj je, oddělené svislítkem `|`; každý názvem nebo `id` z `cviky.csv` |

Příklad řádku: `Hack squat u zrcadla;Hammer Strength;;Hack Squat|leg_press`

```bash
npm run db:equipment-sql -- docs/import/stroje.csv               # jen vypíše SQL ke kontrole
npm run db:equipment-sql -- docs/import/stroje.csv --migration   # zapíše migraci do supabase/migrations
npx supabase migration up                                        # lokálně; na ostrou databázi `db push --remote`
```

Skript tabulku nejdřív zkontroluje a chyby vypíše po řádcích. Vygenerované SQL jde pustit opakovaně:
stroj se pozná podle názvu a doplní se mu jen prázdné údaje, existující vazby zůstanou. Když tabulka
odkazuje na cvik, který v katalogu není, celá migrace selže a nic se nezapíše. Vlastní cvik proto
nejdřív přidej v appce (Nastavení → Cviky), nebo ho do tabulky nedávej.

Takto nahrané stroje a vazby nemají autora, takže je z appky nikdo nepřejmenuje ani nesmaže; opravují
se úpravou tabulky a novou migrací.

### Vedlejší partie cviků

Pro nepřímý týdenní objem (vedlejší partie se počítá za půl série). Tabulka je `docs/import/cviky-kontrola.csv`:
jeden cvik na řádek, sloupec `id` a sloupec `vedlejsi` s partiemi oddělenými svislítkem. Ostatní sloupce
(název, hlavní partie, stroje) jsou jen pro orientaci a import je ignoruje; jen podle `partie` zkontroluje,
že hlavní partie není mezi vedlejšími.

Partie jde psát klíčem nebo česky: `chest` prsa, `upper_back` horní záda, `lower_back` spodní záda,
`lats` latissimy, `front_delts` přední delty, `lateral_delts` boční delty, `rear_delts` zadní delty,
`biceps`, `triceps`, `quadriceps` kvadricepsy, `hamstrings` hamstringy, `glutes` hýždě,
`adductors` adduktory, `calves` lýtka, `abs` břicho.

Příklad řádku: `incline_db_press;Low Incline Dumbbell Press;chest;per_hand;reps;triceps|front_delts;Adjustable Incline Bench`

```bash
npm run db:muscles-sql -- docs/import/cviky-kontrola.csv               # jen vypíše SQL ke kontrole
npm run db:muscles-sql -- docs/import/cviky-kontrola.csv --migration   # zapíše migraci do supabase/migrations
npx supabase migration up                                              # lokálně; na ostrou databázi `db push --remote`
```

Prázdné `vedlejsi` cviku vedlejší partie smaže, cvik, který v tabulce není, zůstane beze změny. Neznámý
cvik nebo partie zastaví celý import.

## Nasazení

Nic z toho neproběhne samo. Do produkce se nasazuje jen vědomě.

### 1. Supabase

1. Založ projekt na supabase.com (bezplatný tarif).
2. Aplikuj migrace:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref projektu>
   npx supabase db push --remote
   ```
3. V dashboardu, Authentication:
   - **vypni „Confirm email"**. Vestavěné odesílání e-mailů doručuje jen členům týmu projektu
     (2 zprávy za hodinu), kamarádům by potvrzení nikdy nepřišlo.
   - nastav minimální délku hesla na 8.
   - **Site URL** nastav na adresu aplikace (např. `https://<uživatel>.github.io/<repo>/`).
     Aplikace e-mailové odkazy nepoužívá, ale ať výchozí hodnota neukazuje na localhost.
4. Z Project Settings → API si vezmi **URL** a **publishable key**. Secret key do aplikace ani
   do repozitáře nikdy nepatří.

### 2. GitHub Pages

Repozitář musí být veřejný (bezplatný tarif). Před prvním commitem si v repu nastav
noreply e-mail GitHubu, jinak bude tvůj e-mail veřejný v každém commitu:

```bash
git config user.email "<id>+<uživatel>@users.noreply.github.com"
```

1. Settings → Pages → Source: **GitHub Actions**.
2. Settings → Secrets and variables → Actions → **Variables**:
   `VITE_SUPABASE_URL` a `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Push do `main` spustí `.github/workflows/deploy.yml`: lint, typecheck, unit testy, build,
   nasazení. Databázové a prohlížečové testy v CI neběží (potřebují Docker); pusť je lokálně.

Aplikace používá relativní cesty a hash routing, takže funguje pod libovolnou podcestou.

### 3. Instalace na iPhone

1. Otevři adresu aplikace v **Safari** (jiné prohlížeče na iOS instalaci nenabízejí stejně).
2. Sdílet → **Přidat na plochu**.
3. Spusť z plochy a přihlas se. Nainstalovaná aplikace má vlastní úložiště oddělené od Safari,
   takže přihlášení ze Safari se nepřenese.

Co čekat na iOS:

- Po prvním načtení se aplikace spustí i bez připojení a trénink jde celý zapsat offline.
- Časovač pauzy počítá správně i po návratu do aplikace, ale **zvukové ani jiné upozornění na
  pozadí není zaručené**. Systém stránku na pozadí uspává.
- Nová verze se nabídne pruhem nahoře, nikdy uprostřed tréninku.

Ruční test na iPhonu před pozváním kamarádů: instalace, přihlášení, trénink v letovém režimu
včetně zavření a znovuotevření aplikace, dokončení, zapnutí sítě a kontrola, že trénink
je v Historii bez štítku „čeká na odeslání".

## Provoz

### Zapomenuté heslo

Aplikace e-maily neposílá. Správce nastaví dočasné heslo skriptem a pošle ho soukromě;
člen si ho pak změní v Nastavení.

```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SECRET_KEY=<secret key> \
  node scripts/reset-password.mjs kamarad@example.com
```

Secret key měj jen v shellu, ne v souboru v repozitáři.

### Smazání účtu a export

Každý si může v Historii stáhnout svá data (JSON) a v Nastavení smazat účet. Smazání odstraní
účet, plán, tréninky i členství; skupiny, které uživatel spravuje, zaniknou.

### Zálohy

Bezplatný tarif Supabase nemá automatické zálohy s obnovou. Zálohuj si databázi sám, třeba
jednou měsíčně:

```bash
npx supabase db dump --linked -f backup-schema.sql
npx supabase db dump --linked --data-only -f backup-data.sql
```

Soubory obsahují osobní data členů: nepatří do veřejného repozitáře.

### Limity bezplatných tarifů

- **Supabase projekt se po týdnu bez provozu uspí.** Stačí ho v dashboardu probudit; data
  zůstávají. Tréninky zapsané mezitím čekají v telefonech a odešlou se potom.
- Nejvýš 2 aktivní projekty na účet, 500 MB databáze. Jeden rok tréninků jedné osoby
  jsou řádově tisíce řádků.
- Registrovat se může kdokoli, kdo zná adresu. Bez pozvánky nevidí nic cizího. Kdyby to vadilo,
  po připojení všech vypni v dashboardu nové registrace.

## Známá omezení

- Rozpracovaný trénink žije jen v telefonu, na server jde při dokončení.
- Skupiny a tréninky ostatních fungují jen online.
- Historie a progres pracují s posledními 60 tréninky; export obsahuje všechny.
- Testováno v Chromiu s mobilním rozlišením. Na skutečném iPhonu zatím ne.
