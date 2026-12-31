# Rozhodnutí a odchylky od startovní migrace

Startovní `migration.sql` ze zadání se nikdy nespouštěla. Platná je
`supabase/migrations/`. Tady je, co se proti ní změnilo a proč.

## Bezpečnost

- **Funkce nesmí volat `anon`.** Původní `revoke ... from public` nestačí: Supabase dává
  `anon` a `authenticated` vlastní grant. Migrace ruší výchozí práva a uděluje `execute`
  jen roli `authenticated`, funkci po funkci.
- **`anon` nemá žádná práva na tabulky.** Aplikace bez přihlášení nic nečte.
- **Práva role `authenticated` na tabulky uděluje migrace výslovně** (`20261202170000_explicit_grants.sql`).
  Dřív se spoléhalo na výchozí práva platformy; hostovaný projekt založený bez volby „Grant API access
  to new tables automatically" je nemá a každý dotaz pak končil „permission denied". Co člen smí číst
  a měnit, dál rozhoduje RLS. **Nová tabulka v další migraci musí práva udělit sama.**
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
- **Historie pracuje s posledními 60 tréninky**, stejně jako minulé hodnoty a střídání dnů. Export obsahuje
  všechny. Progres načítá od 2026-12-06 celou historii, viz „Vývoj v čase".
- **Odhad 1RM (Epley) jen pro 1–10 opakování.** U shybů jen se zadanou tělesnou váhou.
- **Doporučení progrese** se do 2026-12-09 ukazovalo jen když poslední trénink splnil všechny předepsané
  série na horní hranici opakování s RIR aspoň na předepsaném minimu, s pevným krokem 2,5 kg. Nahradil
  ho „Cíl na dnešek a vlastní krok váhy". Zapsané hodnoty se dál nikdy nemění samy.
- **Objem se počítal jen přímý** (série na hlavní partii cviku) do 2026-12-03; nepřímý viz „Nepřímý objem".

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
  pauzy. Zapisuje se, ale není to pracovní série: nepočítá se do „x/y sérií", do týdenních
  sérií, do síly, do minulých hodnot ani do návrhu progrese. Před shazovačkou se nespouští pauza.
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
- **Čísla se srovnávají jen na stejném stroji.** Trénink začíná na stroji z minula s jeho hodnotami
  (bez historie na výchozím stroji cviku, viz „Automatický výběr stroje").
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
- U každého cviku se nabízí celý seznam strojů; stroje navázané na cvik jsou první (viz níže).
- Přehled se po odeslání tréninku z fronty sám načte znovu (dřív mohl zůstat bez čerstvých hodnot).

## Skládání vlastního plánu (2026-12-02)

- **Plán se upravuje v appce** (Přehled → Upravit plán): dny (přidat, přejmenovat, smazat, pořadí),
  cviky ve dni (přidat z katalogu, odebrat, pořadí), předpis (série, opakování, RIR, pauza), superset.
- **Ukládá se celý naráz** přes `save_plan`: buď se uloží všechno, nebo nic. Funkce běží s právy
  volajícího, takže na cizí plán nedosáhne; čísla hlídají omezení tabulek.
- **Jeden plán na člena** platil do 2026-12-03; viz „Víc plánů" a „Volný trénink" níže. Vlastní cviky přibyly, viz níže.
- **Dny se střídají podle pořadí a rozlišují názvem**, proto musí být názvy v plánu jedinečné
  (index `workout_plan_days_label_key`). Nejvýš 14 dnů a 30 cviků na den.
- **Superset** je vazba cviku na ten pod ním. První z dvojice nemá vlastní pauzu.
- **Změny platí od dalšího tréninku.** Rozdělaný trénink i historie mají vlastní kopii předpisu.
- **Úprava potřebuje připojení.** `reset_plan` vrátí výchozí plán A/B/C.
- **Katalog rozšířen o 37 běžných cviků** (celkem 54) a o partie přední delty a hýždě.
- Přepínač dnů na Přehledu se přizpůsobí počtu dnů.

## Vlastní cviky a vazba cvik–stroj (2026-12-02)

- **Katalog cviků je společný a dá se rozšiřovat.** Vlastní cvik přidá kdokoli (název, hlavní partie,
  způsob počítání váhy) a uvidí ho všichni. Přejmenovat, změnit partii a smazat ho může jen autor.
  Vestavěné cviky z appky měnit nejde.
- **Způsob počítání váhy se po přidání nemění**, zapsané váhy by přestaly být srovnatelné.
- **Smazat jde jen cvik, na který nic neodkazuje.** Jakmile je v něčím plánu nebo v zapsaném tréninku,
  databáze smazání odmítne; přejmenovat ho jde dál. Historie si název drží sama.
- **Vlastní cviky mají id `custom_<uuid>`**, vestavěná id zůstávají a nikdy se nesrazí.
- **Vazba cvik–stroj** (`exercise_equipment`) říká, na kterých strojích se cvik dělá. Je sdílená,
  přidat ji může kdokoli, odebrat jen ten, kdo ji přidal. Výběr stroje při tréninku nabízí navázané
  stroje první (před oblíbenými). Stroj přidaný přímo ve výběru u cviku se na ten cvik naváže sám.
- **Vazby jsou zatím jen příprava:** tabulka, práva a obrazovka existují, data dodá David jako CSV.
  `scripts/import-equipment.mjs` z něj udělá migraci (stroje + vazby), kterou jde pustit opakovaně a
  která selže celá, když odkazuje na neznámý cvik. Formát je v README. Nahrané stroje a vazby nemají
  autora, z appky je tedy nikdo nezmění.
- **Správa** je v Nastavení → Cviky (katalog podle partií, hledání, nový cvik, stroje k cviku) a
  Nastavení → Stroje. Nový cvik jde založit i přímo při přidávání cviku do plánu.
- Partie cviku je omezená na 13 známých hodnot (kontrola v databázi), další přidá migrace.

## Katalog a stroje z Davidovy tabulky (2026-12-02)

- **Katalog má 63 vestavěných cviků.** Migrace `20261202000600_catalog_update.sql` přidala devět
  (back extension a její výdrž, prone row, asistované shyby / chin-upy / dipy, hip abduction,
  hip adduction, belt squat) a partie spodní záda a adduktory. Stávající cviky, id ani výchozí plán
  se nezměnily; `prone_row` je jiný cvik než `tbar_row`.
- **Nový způsob počítání váhy `assisted_load`**: zapsaná váha je dopomoc v kg, nikdy záporná, a méně
  znamená těžší. Návrh progrese radí dopomoc ubrat (při nule už nic), odhad 1RM se nepočítá,
  v Progresu je nejlepší série ta s nejmenší dopomocí. `added_load` se nemění, včetně záporných
  hodnot dopomoci zapsaných postaru; nic se zpětně nepřepočítává. Asistovaný cvik má vlastní
  historii a progresi, nezávislou na neasistovaném.
- **Stroje jsou z `docs/import/stroje.csv`** (32 strojů, 62 vazeb na cviky), migrace
  `20261202150817_equipment_data.sql` vygenerovaná skriptem. Výrobce a modely jsou předběžné,
  poznámka u stroje říká „ověřit na místě"; prázdný výrobce u obecného vybavení je záměr.
- Poznámka stroje se ukazuje ve výběru pod názvem.

## Cviky měřené časem (2026-12-02)

- **Cvik říká, čím se měří** (`exercises.tracking_type`: `reps` nebo `duration`). Všechno dosavadní
  je `reps`; na čas je zatím jen `back_extension_hold`. U vlastního cviku se to volí při přidání
  a potom už nejde změnit, stejně jako způsob počítání váhy.
- **Časová série ukládá sekundy** (`workout_sets.duration_seconds`) a nemá opakování ani RIR. Váha je
  nepovinná u každého typu zátěže. Série si nese vlastní kopii typu měření, takže historie nezávisí
  na pozdějších změnách katalogu. Databáze nedovolí sekundy u série na opakování ani naopak.
- **Cílový rozsah v plánu (`reps_min`, `reps_max`) je v jednotce cviku:** opakování, nebo sekundy.
  Samostatné sloupce pro čas nejsou, stávající plány se neměnily. V editoru plánu má cvik na čas
  krokovače „Čas od / do" po 5 s a RIR se u něj nenastavuje.
- **Při tréninku** je místo opakování pole a krokovač sekund (po 5 s, z prázdného pole od cíle nebo od
  minula). **Stopky v appce nejsou:** čas se měří vedle (hodinky) a zapíše se. Byly postavené a na
  Davidovo přání 2026-12-02 zase odebrané.
- **Srovnání:** při stejné váze vyhrává delší výdrž, jinak těžší série. Žádné skóre z váhy a času
  dohromady a žádný odhad 1RM. Graf v Progresu ukazuje sekundy, dokud je váha stejná, jinak váhu.
- **Návrh progrese** u cviku na čas: když všechny předepsané výdrže dosáhnou horního cíle v sekundách,
  navrhne přidat váhu. RIR se nevyžaduje.
- **Týdenní objem** počítá časovou sérii jako jednu sérii, stejně jako sérii na opakování.
- **Náhrada cviku jiným typem měření** nepřevádí rozsah: dostane výchozí (30–60 s, nebo 8–12 opakování).
- **Tréninky ostatních ve Skupině ukazují u výdrže sekundy** („45 s", se zátěží „10 kg × 30 s").
  Nejlepší je těžší série, při stejné váze delší výdrž (doplněno 2026-12-03).
- **Výdrž nemá shazovačku ani přepínač „Přidaná zátěž / Dopomoc"** (2026-12-03). Tlačítka se u cviku
  na čas nenabízejí a výdrž se nikdy nebere jako s dopomocí. Shazovačku, která už v rozdělaném
  tréninku je, jde dál zrušit.

## Automatický výběr stroje (2026-12-03)

- **Stroj se u cviku předvyplní i bez historie.** Pořadí: (1) stroj z minulého tréninku toho cviku,
  (2) jinak jediný stroj navázaný na cvik, (3) při více navázaných jediný oblíbený mezi nimi,
  (4) jinak nic a vybere se ručně. Platí při založení tréninku i při náhradě cviku.
- **Minulý trénink bez stroje se nebere jako volba „bez stroje".** Stroj se předvyplní a minulé hodnoty
  i návrh progrese se převezmou ze zápisu bez stroje, dokud na tom stroji není vlastní historie; jakmile
  je, platí ta (i když je starší). Převzetí platí jen pro výchozí stroj cviku, jiný stroj dál začíná
  od nuly. Důsledek: kdo cvičí záměrně bez stroje cvik, který má výchozí stroj, musí ho pokaždé odebrat.
- **Odvozuje se z vazeb cvik–stroj, v plánu stroj není.** Bez změny databáze. K 2026-12-03 má každý
  z 62 cviků s vazbou právě jeden stroj; stroj v plánu má smysl řešit, až jich bude u cviků víc.
- **Stroj přidaný ve výběru u cviku se na cvik naváže**, takže cvik pak má dva stroje a výchozí přestane
  být jednoznačný. V praxi rozhodne krok 1 (stroj z minula), jinak oblíbený.
- **Věta „Na tomhle stroji poprvé" se ukazuje jen po přepnutí** ze stroje (nebo z „bez stroje"), na
  kterém cvik hodnoty měl. U cviku bez jakékoli historie s předvyplněným strojem se neukazuje.
- **Offline:** seznam strojů s vazbami a oblíbenými se ukládá do telefonu při každém načtení Přehledu
  a při startu tréninku. Bez připojení se použije uložený; když v telefonu ještě není, trénink se
  založí bez předvyplněných strojů.

## Volný trénink a cvik navíc (2026-12-03)

- **Volný trénink** (Přehled → Volný trénink) je trénink mimo plán. Začíná prázdný, bez připojení
  a hned; cviky se přidávají až při cvičení. Plán nemění.
- **„Přidat cvik" je v každém tréninku**, i v tom z plánu, a platí jen pro ten jeden trénink. Cvik se
  vybírá ze společného katalogu (hledání, nový vlastní cvik) a přidá se na konec. Nejvýš 30 cviků.
- **Předpis přidaného cviku:** je-li cvik v plánu, vezme se odtud (první výskyt; bez vlastní pauzy
  v supersetu dostane 2 minuty). Jinak stejný výchozí jako v editoru plánu: 3 série, 8–12 opakování,
  RIR 1–2, pauza 2 minuty; u výdrže 30–60 s.
- **Přidaný cvik začíná jako každý jiný:** minulé hodnoty, návrh progrese a stroj podle pravidla pro
  automatický výběr. Seznam cviků se bez připojení bere z telefonu.
- **Bez změny databáze.** Volný trénink se ukládá pod vyhrazeným názvem dne „Volný"; den plánu se tak
  jmenovat nesmí (hlídá editor plánu, ne databáze). V appce se píše „Volný trénink".
- **Střídání dnů se řídí posledním dokončeným tréninkem, jehož den je v plánu.** Volný trénink ho
  neposouvá. Stejně tak trénink dne, který byl mezitím přejmenován nebo smazán: dřív po něm pořadí
  spadlo zpět na první den. Hledá se v historii uložené v telefonu (posledních 60 tréninků).
- Volný trénink se počítá do Historie, Progresu i týdenního objemu a ve Skupině je vidět jako každý
  jiný. Uložit ho jako šablonu nebo den plánu nejde; víc plánů dál není.

## Víc plánů (2026-12-03)

- **Člen může mít až 10 pojmenovaných plánů, aktivní je právě jeden.** Přehled, start tréninku i předpis
  cviku přidaného během tréninku se řídí aktivním. Správa je na Přehled → Plány.
- **Aktivní je plán, na který se přepnulo naposledy** (`workout_plans.activated_at`); kdo nikdy nepřepnul,
  má aktivní svůj nejstarší plán. Stávajícím členům se tak nic nezměnilo a migrace nic nepřepisuje.
  Stejné pravidlo počítá databáze (`active_plan_id()`) i appka.
- **Nový plán** vzniká jako kopie aktivního, jako výchozí A/B/C, nebo prázdný, a sám se aktivním nestane.
  Prázdný jde rovnou do editoru; plán bez dnů nejde nastavit jako aktivní.
- **Po přepnutí se dny střídají od prvního.** Do pořadí se počítají jen tréninky dokončené po přepnutí,
  takže stejné názvy dnů ve dvou plánech (A v obou) pořadí nepletou. Kdo nepřepnul, má pořadí jako dosud.
- **Poslední plán smazat nejde.** Smazáním aktivního se aktivním stane ten, na který se přepnulo před ním
  (jinak nejstarší), a jeho pořadí začíná znovu.
- **Názvy plánů jsou u člena jedinečné** bez ohledu na velikost písmen, 1 až 80 znaků.
- **Všechno kolem plánů potřebuje připojení** (založení, přepnutí, přejmenování, smazání, úprava).
  Trénink z aktivního plánu a volný trénink fungují offline dál; plány se pamatují v telefonu.
- **Editor upravuje plán, který se otevře** (`/plan/<id>`), i neaktivní. `save_plan` a `reset_plan` berou
  id plánu; bez něj pracují s aktivním, takže starší verze appky funguje i po migraci.
- **Historie, progres a minulé hodnoty na plánech nezávisí**, vedou se po cvicích. Rozdělaný trénink má
  vlastní kopii předpisu a přepnutí se ho netýká.
- **Výběr dne mimo pořadí** šel vždy (řádek dnů na Přehledu), jen nebyl poznat. Nad řádkem je teď
  nápověda a po výběru text, že jde o den mimo pořadí; pořadí naváže za odcvičeným dnem.
  Při rozdělaném tréninku nápověda místo toho říká, že jiný půjde začít až po jeho dokončení
  nebo zahození.
- Migrace `20261203120000_multiple_plans.sql`: žádná nová tabulka, dva sloupce, index na název a funkce
  `create_plan`, `rename_plan`, `activate_plan`, `delete_plan`, `active_plan_id`. Všechny jen pro
  přihlášené a jen nad vlastními plány; pomocná funkce pro kopii výchozího plánu není volatelná přes API.
- Sdílení plánů s kamarády a plánování plánů v čase nejsou.

## Nepřímý objem (2026-12-03)

- **Cvik může mít vedlejší partie** (`exercises.secondary_muscles`). Série se dál celá počítá hlavní partii;
  každé vedlejší partii se počítá jako nepřímá, za půl série. V Progresu je to v týdenní tabulce za
  plusem („3+1,5"), přímé a nepřímé série se nesčítají do jednoho čísla.
- **Týká se jen přehledu objemu.** Návrh progrese, minulé hodnoty, historie ani export se nemění.
- **Vedlejší partie se berou z katalogu, jak je teď**, ne z kopie u série. Doplnění nebo oprava dat se
  proto projeví i zpětně u už zapsaných tréninků. Hlavní partii si série nese sama jako dosud.
- **Data plní jen migrace.** Sloupec není v právech pro zápis, appka ho jen čte; u vlastních cviků se
  vedlejší partie zatím nezadávají. Databáze odmítne neznámou partii i hlavní partii mezi vedlejšími.
- **Zatím je sloupec prázdný**, takže se nic nezobrazuje jinak. Data dodá David v tabulce
  `docs/import/cviky-kontrola.csv`; `npm run db:muscles-sql` z ní udělá migraci (formát v README).
- Stejná tabulka ukazuje u každého cviku jeho stroje, jak jsou na produkci (stav 2026-12-03, shodný
  s `docs/import/stroje.csv`: 32 strojů, 62 vazeb; bez stroje je jen `skull_crusher`). Sloupec `stroje`
  je jen ke čtení, import ho ignoruje; změny vazeb se zapracují zvlášť.

## Stroj v plánu, výběr stroje a tělesná váha (2026-12-03 večer)

- **Stroj jde nastavit v plánu** u cviku (editor plánu → cvik → Stroj). Nahrazuje ranní rozhodnutí
  „stačí odvození". Pořadí při startu tréninku je teď: (1) stroj z plánu, (2) stroj z minulého
  tréninku cviku, (3) jediný navázaný stroj, (4) jediný oblíbený mezi navázanými, (5) nic.
- **Stroj z plánu platí vždy**, i když se minule cvičilo jinde. Při tréninku ho jde pro ten den
  přepnout; příště se zase nabídne ten z plánu. Čísla zůstávají per stroj: na stroji z plánu se ukáže
  jeho vlastní historie, do té doby hodnoty zapsané bez stroje, nikdy hodnoty z jiného stroje.
- Platí i pro cvik přidaný během tréninku, pokud je v plánu se strojem. Neplatí pro náhradu cviku.
  Kopie plánu si stroje nese; smazáním stroje se u cviku v plánu výběr jen vyprázdní.
- **Výběr stroje ukazuje jen stroje navázané na cvik** a tlačítko „Zobrazit všechny stroje". Hledání
  prohledává celý seznam vždy. U cviku bez navázaného stroje se ukáže rovnou celý seznam. Důvod: s mnoha
  oblíbenými se pod strojem cviku nabízely stroje na úplně jiné partie.
- **Tělesná váha je v Nastavení** a předvyplní se do každého tréninku; v tréninku ji jde přepsat jen pro
  ten den. Když v Nastavení není, použije se jako dosud ta naposledy zapsaná v telefonu. Rozsah 20–400 kg,
  jedno desetinné místo.
- **Váha je soukromá:** je v nové tabulce `member_settings` (jen vlastní řádek, RLS), ne v `profiles`,
  které čtou členové společné skupiny. Je v exportu dat a maže se s účtem.
- **Offline:** váha se pamatuje v telefonu (obnovuje se při načtení Přehledu), start tréninku na server
  nečeká. Uložení v Nastavení potřebuje připojení.
- Migrace `20261203220000_plan_machine_bodyweight.sql`: sloupec `workout_plan_exercises.equipment_id`,
  úprava `save_plan` a `create_plan` (stejné signatury), tabulka `member_settings` s vlastními právy.
  Starší verze appky stroj neposílá, takže uložením plánu z ní by se výběr strojů vymazal.

## Vývoj v čase a zlepšení po partiích (2026-12-06)

- **Cvik v Progresu se otevírá na vlastní obrazovce** (`/progres/rada/<klíč>`): graf se skutečnou časovou
  osou přes všechny tréninky, přepínač míry, změna od začátku a za poslední 4 týdny, rekord a seznam
  všech tréninků cviku se všemi pracovními sériemi (odkaz do Historie). Malý graf v rozbaleném řádku
  seznamu zmizel. Řada je dál cvik + způsob počítání váhy + stroj; má-li cvik víc řad, přepíná se mezi nimi.
- **Míry:** Síla (odhad 1RM z nejlepší série tréninku), Váha (nejtěžší série), Objem (váha × opakování za
  všechny pracovní série včetně shazovaček). Výdrž má čas a případně váhu, cvik s dopomocí jen dopomoc (méně je lépe).
- **Síla pro vývoj se počítá ze všech sérií**, opakování nad 20 už odhad nezvyšují (změna 2026-12-31).
  Původní hranice 12 vyřazovala série v rozsazích 10–15 a 10–20: kdo se zlepšil z 10 na 13 opakování,
  tomu síla klesla nebo zmizela. Nad 10 opakování je odhad méně přesný, pro srovnání cviku se sebou stačí. Odhad 1RM u nejlepší série v seznamu cviků zůstává 1–10.
- **Shazovačky v detailu cviku (2026-12-31):** přičítají se jen do Objemu; u tréninku je vidět, kolik z něj
  dělají, a jejich opakování stojí za sérií, na kterou navázaly (`21,25 × 7 → 3/3`). Série se shazováním
  zůstává jednou sérií a do síly nevstupuje: opakování v shazovačce určuje hlavně únava před ní.
- **Zlepšení podle partií:** každá řada se srovná sama se sebou (síla v prvním tréninku období proti
  poslednímu, v procentech) a partie ukáže průměr svých řad; kilogramy z různých strojů se nikdy nesčítají.
  Celkové číslo je průměr všech řad, ne průměr partií. Období: 4 týdny, 3 měsíce (13 týdnů), vše.
- **Cvik se počítá jen do hlavní partie**, vedlejší partie do zlepšení nevstupují.
- **Nepočítají se** výdrže, cviky s dopomocí, shyby bez tělesné váhy a řady, které
  mají v období jediný trénink (ty se vypíšou počtem jako nezapočtené).
- **Čára zlepšení** je v každém tréninku průměr toho, kde řady stojí proti svému začátku; řada drží poslední
  hodnotu do svého dalšího tréninku. Když se přidá nová řada (začíná na 0 %), čára poklesne.
- **Srovnání prvního a posledního tréninku je citlivé na jeden slabý den.** Zvoleno pro srozumitelnost;
  vyhlazení (třeba průměr prvních a posledních dvou tréninků) je možné později.
- **Progres načítá celou historii** po stránkách a ukládá ji do telefonu zvlášť. Bez připojení se použije
  čerstvější seznam posledních 60 tréninků a starší tréninky z posledního úplného načtení.
- **Seznam cviků jde řadit podle strojů.** Beze změny databáze.

## Cíl na dnešek a vlastní krok váhy (2026-12-09)

- **Nahrazuje dřívější „Doporučení progrese"** (hláška jen při všech sériích na horní hranici s vyplněným
  RIR). Karta cviku teď ukazuje cíl vždy, když má z minula čísla na stejném stroji.
- **Dvojitá progrese:** na stejné váze o opakování víc v každé sérii, která ještě není na horní hranici
  („minule 8 / 7 / 6, dnes 8 / 8 / 7" při rozsahu 6–8). Když jsou všechny předepsané série nahoře, cíl je
  váha o krok vyšší a spodní hranice opakování. Dopomoc se místo toho ubírá, výdrž se prodlužuje po 5 s
  a po dosažení horní hranice přidává zátěž.
- **RIR rozhoduje jen tam, kde je vyplněný.** Série bez RIR se posuzuje podle opakování. Když jsou
  opakování nahoře, ale vyplněný RIR je pod předepsaným minimem, cíl je totéž znovu s rezervou.
- **Chyběla-li minule série**, míří chybějící na to, co dosáhla poslední odcvičená, a váha se nepřidává.
- **Stání na místě:** tři poslední tréninky cviku na stejném stroji se stejnou nejvyšší váhou a žádný
  z pozdějších dvou nepřinesl víc opakování než první. Cíl je pak váha asi o desetinu nižší (zaokrouhlená
  na krok, vždy nižší než dosud) na horní hranici opakování. Neplatí pro dopomoc a výdrže. Počítá se
  z posledních 60 tréninků v telefonu.
- **Cíl je jen nápověda.** Nic nevyplní sám; tlačítko „Cíl …" u rozepsané série hodnoty vyplní na jedno
  klepnutí a série se dál potvrzuje přes Hotovo. Pole bez hodnot dál přebírají čísla z minula.
- **Cíl se počítá při zobrazení** z minulých sérií a dnešního předpisu, neukládá se do rozdělaného
  tréninku. Po přepnutí stroje se proto řídí čísly toho stroje.
- **Vlastní krok váhy u cviku** (0,5 až 10 kg, výchozí 2,5) se volí v nabídce „…" na kartě cviku. Platí
  pro cíl i krokovač. Je to údaj člena: `member_settings.weight_steps` (jsonb `{ id cviku: kg }`, migrace
  `20261209100000_weight_steps.sql`), čte a píše ho jen on. Krok je na cvik, ne na stroj.
- **Krok se uloží do telefonu hned** a na server se pošle okamžitě nebo při příštím načtení nastavení
  (Přehled, Nastavení). Bez připojení tedy platí na tomhle telefonu a jinde až po odeslání; appka o čekajícím
  odeslání nic nehlásí.

- **Kompaktní podoba (2026-12-10, David vybral ze tří návrhů):** „Minule" a „Cíl" jsou dva řádky pod sebou
  ve tvaru `25×8 · 27,5×8 · 27,5×7`, každá série zvlášť. Jednotka „kg" tu není (je u pole váhy hned pod
  tím), název stroje u „Minule" taky ne (je ve výběru stroje pod tím). V cíli jsou podbarvená čísla, která
  se proti minulu mění; místo věty je za řádkem jen krátká poznámka tam, kde čísla nestačí („+2,5 kg",
  „RIR ≥ 1", „všechny série", „bez posunu, uber"). Celá věta zůstává pro čtečky obrazovky. Řádky sérií
  a tlačítko „Cíl …" dál píšou „kg".

- **Váha zvednutá během tréninku (2026-12-10, na Davidův podnět):** když zátěž v minulém tréninku šla
  od série k sérii jen nahoru (25, 27,5, 27,5), cíl míří všechny série na tu nejtěžší. Staví na sériích,
  které na ní proběhly (+1 opakování, kde nejsou nahoře), a ostatní dostanou nejnižší počet, který na ní
  padl: z 25×8 · 27,5×8 · 27,5×7 je cíl 27,5×8 · 27,5×8 · 27,5×7. Další krok váhy přijde, až je na
  nejtěžší zátěži odcvičený plný počet sérií na horní hranici. Když zátěž někde klesla (odlehčená série),
  platí dál pravidlo po sériích. U dopomoci je těžší menší dopomoc.

## Otevřené

- Sdílení je jeden přepínač na profil, platí pro všechny skupiny uživatele.
