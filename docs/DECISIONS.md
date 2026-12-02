# Rozhodnutí a odchylky od startovní migrace

Startovní `migration.sql` ze zadání se nikdy nespouštěla. Platná je
`supabase/migrations/`. Tady je, co se proti ní změnilo a proč.

## Bezpečnost

- **Funkce nesmí volat `anon`.** Původní `revoke ... from public` nestačí: Supabase dává
  `anon` a `authenticated` vlastní grant. Migrace ruší výchozí práva a uděluje `execute`
  jen roli `authenticated`, funkci po funkci.
- **`anon` nemá žádná práva na tabulky.** Aplikace bez přihlášení nic nečte.
- **`auth.uid()` je v politikách obalené `(select ...)`**, aby se nevyhodnocovalo po řádcích.

## Tréninky se ukládají jen přes RPC

- `save_session(p_session, p_expected_revision)` uloží celý trénink i se sériemi v jedné
  transakci. Přímý zápis do `workout_sessions` / `workout_sets` klient nemá (jen čtení).
- Důvody: revizi nejde obejít přímým updatem; přečíslování sérií nenaráží na unikátní klíč;
  odpadá pořadí „nejdřív trénink, pak série, pak dokončení" z původního sync kontraktu.
- **Idempotence:** payload nese `mutation_id`. Opakované odeslání téže mutace (ztracené
  potvrzení) vrátí aktuální revizi a nic nezmění.
- **Souběh:** jiná revize, než klient čekal, skončí chybou `revision_conflict`. MVP neslučuje.
- **Mazání:** `delete_session` zapíše náhrobek do `deleted_sessions`. Stará fronta tak
  smazaný trénink neobnoví (`session_deleted`).

## Synchronizace

- **Rozpracovaný trénink žije jen v telefonu** (IndexedDB) a na server jde až při dokončení.
  Odchylka od sync kontraktu ve specifikaci, který počítal s průběžným posíláním. Důvody:
  nedokončené tréninky na serveru nikdo nečte (feed ukazuje jen dokončené), zahození konceptu
  nepotřebuje žádné volání a nevznikají osiřelé koncepty. Cena: když se telefon uprostřed
  tréninku rozbije, ten jeden trénink je pryč.
- **Dokončení je lokální a atomické:** koncept se v jedné transakci změní na položku fronty
  (`outbox`). Odeslání řeší fronta: hned, při obnovení připojení, při návratu do aplikace
  a každých 5 s s prodlevou 2 s → 5 min.
- **Výpadek připojení se opakuje donekonečna.** Konflikt revize a smazaný trénink čekají na
  uživatele (export nebo zahození), neznámá chyba po pěti pokusech také. Nic se nezahazuje samo.
- **Fronta se nikdy neodešle pod jinou identitou** a všechna lokální data nesou ID vlastníka.
- **Odhlášení maže data uživatele z telefonu**; pokud něco není na serveru, nejdřív se zeptá.
- **Plán, poslední trénink, katalog a minulé hodnoty se pamatují v telefonu.** Platí novější
  z dvojice server / telefon, takže trénink dokončený offline se počítá hned.
- Automatické opakování požadavků v klientu Supabase je vypnuté: offline musí selhat hned.

## Úpravy tréninku nad rámec specifikace (přání 2026-12-01)

- **Vynechat partii před startem** („bolí mě nohy"): na přehledu se vyberou partie, jejich cviky
  se přeskočí nebo nahradí cvikem jiné partie, který v daném dni není. Přeskočení jde během
  tréninku vrátit. Plán se tím nemění, platí jen pro ten jeden trénink.
- **„Později"** (obsazený stroj): cvik se přesune na konec tréninku i se zapsanými hodnotami.
  Superset se přesouvá celý. Pořadí v historii odpovídá skutečně odcvičenému pořadí.

## Historie a progres

- **Úprava a smazání tréninku jdou stejnou frontou** jako dokončení. Úprava nese revizi, na které
  stojí; když ji mezitím změnilo jiné zařízení, skončí konfliktem a čeká na uživatele.
- **Trénink, který čeká na odeslání, nejde upravit** (telefon nezná revizi serveru). Smazat jde:
  pokud nikdy neopustil telefon, jen zmizí z fronty; jinak se pošle bezpodmínečné smazání.
- **`delete_session` zapisuje náhrobek i pro ID, které server nezná.** Opožděné uložení tak
  smazaný trénink nevytvoří.
- **Historie a progres pracují s posledními 60 tréninky.** Export obsahuje všechny.
- **Odhad 1RM (Epley) jen pro 1–10 opakování.** U shybů jen se zadanou tělesnou váhou.
- **Doporučení progrese** jen když poslední trénink splnil všechny předepsané série na horní
  hranici opakování s RIR aspoň na předepsaném minimu. Krok je zatím pevný
  (2,5 kg pro všechny typy zátěže včetně jednoruček, upřesněno 2026-12-02), uživatel ho nenastaví. Zapsané hodnoty nikdy nemění.
- **Objem se počítá jen přímý** (série na hlavní partii cviku). Odhad nepřímého objemu ze
  specifikace (násobek 0,5) není implementovaný.

## Skupiny a nastavení

- **Skupiny a feed fungují jen online** a nic z nich se neukládá do telefonu.
- **Sdílení je jeden přepínač na profil** a platí pro všechny skupiny uživatele. Výchozí stav
  je vypnuto, vypnutí platí okamžitě (rozhoduje RLS, ne aplikace).
- **Feed ukazuje jen dokončené tréninky ostatních**: počet sérií a nejtěžší sérii u každého cviku.
- **Kód pozvánky se ukáže jen jednou**, platí 7 dní a do vypršení ho může použít kdokoli, kdo ho
  má, i opakovaně (například odebraný člen). Zneplatnit kód předčasně zatím nejde.
- **Správce nemůže skupinu opustit ani předat**, jen smazat.
- **Smazání účtu** volá `delete_my_account()` a maže vše včetně skupin, které uživatel spravuje.
  Potvrzuje se napsáním slova SMAZAT.
- **Odhlášení je v Nastavení.**

## PWA

- **Service worker ukládá jen kostru aplikace** (JS, CSS, HTML, ikony). Žádné odpovědi API ani
  přihlášení se do jeho cache nedostanou; offline data jsou v IndexedDB pod ID uživatele.
- **Aktualizace na vyžádání:** nová verze se nabídne pruhem a nenabízí se na obrazovce tréninku
  ani dokud je v telefonu rozdělaný trénink.
- **Změna tréninku se zapisuje do telefonu ve chvíli ťuknutí.** Zápis trvá řádově 10 ms; kratší
  okno prohlížeč neumožňuje.
- Manifest má relativní `start_url` a `scope`, takže funguje pod libovolnou podcestou.
- Ikony se generují skriptem `scripts/gen-icons.mjs`.

## Profil a výchozí plán

- Profil i vlastní kopii plánu A/B/C zakládá trigger na `auth.users`. Proběhne právě jednou
  na uživatele, takže upravený plán nikdy nepřepíše. Klient profil nevkládá.
- Jméno se bere z `display_name` v metadatech registrace, jinak `Sportovec`.
- Zdroj plánu je `supabase/default-plan.json`. SQL se z něj generuje (`npm run db:seed-sql`).

## Doplněno do schématu

- `workout_sessions.bodyweight_kg` (nepovinná tělesná váha; bez ní se neodhaduje 1RM shybů).
- Náhradní cviky ze specifikace v katalogu: `cable_pushdown`, `leg_press`, `lat_pulldown`.
- Kontrola hodnot `weight_convention`.
- Pozvánky: `issue_invite`, `redeem_invite`, limit 5 neplatných pokusů za 15 minut.
- `delete_my_account()` pro smazání účtu bez admin klíče.

## Rozhodnuto 2026-12-01

- **E-maily: bez potvrzování, reset hesla ručně.** Vestavěné SMTP Supabase doručuje jen
  členům týmu projektu (2 zprávy za hodinu), vlastní SMTP nechceme. Důsledky:
  - V hostovaném projektu musí být vypnuté „Confirm email".
  - Aplikace nemá obrazovku pro obnovu hesla. Zapomenuté heslo nastaví správce skriptem
    `scripts/reset-password.mjs` (dočasné heslo), člen si ho změní v Nastavení.
  - Registrovat se může kdokoli, kdo zná adresu aplikace, i s cizím e-mailem. Bez pozvánky
    do skupiny nevidí nic cizího. Kdyby to vadilo: po připojení kamarádů registrace vypnout.
- **Hosting: GitHub Pages, veřejné repo.** Důsledky:
  - V gitu nesmí být žádné tajemství. `.env.local` je ignorovaný; veřejný klíč klienta je
    v sestaveném JS tak jako tak.
  - Schéma a RLS politiky jsou veřejně čitelné. Bezpečnost na utajení nestojí.
  - Autor commitů je veřejný: před prvním commitem nastavit v repu noreply e-mail GitHubu.
  - Nasazení přes GitHub Actions dostane `VITE_*` hodnoty z proměnných repozitáře.

## Rozhodnuto 2026-12-02

- **RIR „nevím".** U série jde místo čísla zvolit „?" (zkusil jsem, nevím, kolik by ještě šlo).
  Ukládá se jako `workout_sets.rir_unknown`, `rir` zůstává prázdné. Návrh progrese takovou
  sérii bere jako sérii bez RIR, tedy nic nenavrhne.
- **Stroj u cviku.** Původně volný text s nabídkou v katalogu; nahrazeno společným seznamem strojů,
  viz „Stroje" níže.
- Do katalogu přidán `seated_cable_fly`.

- **Shazovačka.** `workout_sets.drop_set`: řádek navazující na sérii nad ním s menší vahou a bez
  pauzy. Zapisuje se, ale není to pracovní série: nepočítá se do „x/y sérií", do týdenního
  objemu, do minulých hodnot ani do návrhu progrese. Před shazovačkou se nespouští pauza.
- **Ukončit cvik.** Nedokončené série se zahodí a karta se sbalí; bez jediné hotové série se cvik
  bere jako přeskočený. Kartu jde znovu otevřít a série přidat.
- **Přesun cviku** o jedno místo nahoru / dolů; superset se přesouvá celý a je v rámečku.
- Odloženo: databáze strojů Hammer Strength s převodem závaží podle kladek (chybí podklady).

## Vzhled a ovládání (2026-12-02)

Beze změny dat a pravidel, jen jak se to ovládá.

- **Trénink je harmonika.** Rozbalený je jeden cvik, ostatní jsou řádky se stavem. Který cvik je
  rozbalený, se nikam neukládá; po načtení je to první cvik s nedokončenou sérií. V supersetu se po
  odškrtnutí série rozbalí druhý cvik dvojice.
- **Zapisuje se jedna série naráz.** Aktivní série má krokovače (váha po 2,5 kg, stejný krok jako návrh progrese; opakování po 1), RIR jako tlačítka 0–5 a „?" a jedno velké Hotovo. Krok z prázdného pole
  vychází z minulé hodnoty. Jinou váhu jde napsat ručně, i s desetinnými místy (22,5 nebo 21,3). Ostatní série jsou řádky; klepnutím se série otevře k úpravě.
  RIR 6–10 jde dál zapsat jen při úpravě tréninku v Historii.
- **Méně časté akce jsou v nabídce „…"** (později, nahradit, přeskočit, posun, zahřívací série,
  odebrání série). Je to nativní `popover`, takže ho zavře i gesto zpět nebo klepnutí vedle.
- **Shazovačka se u série zapíná tlačítkem** „Jako shazovačka" v otevřené sérii, ne klepnutím na číslo.
- **Spodní lišta je jeden řádek:** pauza a Dokončit. Dokončit je zvýrazněné, až když nic nezbývá.
- **Přehled:** tlačítko Začít je pevně nad spodní lištou, vynechání partií je ikona vedle něj.
  Seznam cviků ukazuje jen název, předpis a minulé hodnoty.
- Vedlejší text je `zinc-400` (kontrast aspoň 4,5 : 1 na kartách).
- **Potvrzení jsou skutečné dialogy** (`<dialog>` jako list u spodního okraje): dokončení a zahození
  tréninku, smazání tréninku, odhlášení s neodeslanými daty, smazání a opuštění skupiny. Zavře je
  i Escape, gesto zpět a klepnutí vedle; to vždy znamená „ne".
- **Progres má u cviku graf** nejlepší série po trénincích (posledních 12). Kreslí odhad 1RM, když
  ho mají všechny body, jinak váhu nejlepší série; dvě míry se v jedné čáře nemíchají. Tabulka pod
  grafem zůstává. Graf je vlastní SVG, bez knihovny.
- **Historie** ukazuje u tréninku počet cviků a délku (jen když vychází na 5 až 300 minut, jinak
  jde o import nebo pozdní uložení). Export je vedlejší akce pod seznamem.
- **Nastavení:** smazání účtu je oddělené od odhlášení a červeně orámované.

## Stroje (2026-12-02)

- **Jeden společný seznam** (`equipment`) pro všechny přihlášené. Přidat stroj může kdokoli, přejmenovat
  a smazat jen ten, kdo ho přidal. Názvy jsou jedinečné bez ohledu na velikost písmen.
- **Oblíbené jsou osobní** (`equipment_favorites`) a ve výběru jsou první, zbytek je podle abecedy.
- **Série nese odkaz na stroj i jeho název** (`workout_sets.equipment_id` a `equipment`). Smazání stroje
  historii nemaže: odkaz zmizí, název zůstane. Neznámý odkaz při ukládání (stroj smazaný, zatímco
  trénink čekal ve frontě) se uloží jako „bez odkazu" a uložení neselže.
- **Čísla se srovnávají jen na stejném stroji.** Trénink začíná na stroji z minula s jeho hodnotami.
  Po přepnutí stroje se minulé hodnoty i návrh progrese vezmou z posledního tréninku na tom stroji;
  na novém stroji není nic a nic se nenavrhuje. Hledá se v historii uložené v telefonu
  (posledních 60 tréninků), takže to funguje i bez připojení.
- **Progres má u cviku zvláštní řadu pro každý stroj.**
- **Přidání stroje, oblíbené a úpravy potřebují připojení.** Výběr z už načteného seznamu jde i offline.
- **Nabídka strojů u cviků z katalogu (`exercises.equipment_options`) je zrušená**, byl to odhad.
  Dříve zapsané názvy migrace převedla na položky seznamu.
- **Záměrně malé.** Tabulka má navíc jen nepovinné `manufacturer` a `note`. Výrobci, modely, posilovny,
  počáteční odpor, svalová taxonomie nebo import se dají přidat později jako sloupce a tabulky
  navázané na `equipment.id`, bez zásahu do zapsaných sérií.
- Stroj se k cviku neváže: u každého cviku se nabízí celý seznam.
- Přehled se po odeslání tréninku z fronty sám načte znovu (dřív mohl zůstat bez čerstvých hodnot).

## Skládání vlastního plánu (2026-12-02)

- **Plán se upravuje v appce** (Přehled → Upravit plán): dny (přidat, přejmenovat, smazat, pořadí),
  cviky ve dni (přidat z katalogu, odebrat, pořadí), předpis (série, opakování, RIR, pauza), superset.
- **Ukládá se celý naráz** přes `save_plan`: buď se uloží všechno, nebo nic. Funkce běží s právy
  volajícího, takže na cizí plán nedosáhne; čísla hlídají omezení tabulek.
- **Jeden plán na člena, cviky jen z katalogu.** Vlastní cviky, víc plánů a jednorázový trénink mimo
  plán nejsou; David o nich zatím nerozhodl.
- **Dny se střídají podle pořadí a rozlišují názvem**, proto musí být názvy v plánu jedinečné
  (index `workout_plan_days_label_key`). Nejvýš 14 dnů a 30 cviků na den.
- **Superset** je vazba cviku na ten pod ním. První z dvojice nemá vlastní pauzu.
- **Změny platí od dalšího tréninku.** Rozdělaný trénink i historie mají vlastní kopii předpisu.
- **Úprava potřebuje připojení.** `reset_plan` vrátí výchozí plán A/B/C.
- **Katalog rozšířen o 37 běžných cviků** (celkem 54) a o partie přední delty a hýždě.
- Přepínač dnů na Přehledu se přizpůsobí počtu dnů.

## Otevřené

- Sdílení je jeden přepínač na profil, platí pro všechny skupiny uživatele.
