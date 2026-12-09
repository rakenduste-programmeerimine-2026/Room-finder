# Room-finder – Ruumileidja

Veebirakendus TLÜ ürituste korraldajatele, mis leiab üritusele parima aja ja
ruumi. Kasutaja koostab ruumigrupid eelisjärjestusega, sisestab võimalikud
päevad ja ajavahemikud (või laadib need CSV-failina) ning valib soovi korral
õppekavad või ained, mille tundidega üritus kattuda ei tohi. Rakendus kogub
ASIOst ruumide hõivatud ajad ja pakub välja parima aja ja ruumi.

Töökeskkond: https://room-finder-orpin.vercel.app

## Probleem

TLÜ ürituse korraldaja peab sobiva aja ja ruumi leidmiseks käima ASIOs käsitsi
läbi mitu ruumi ja mitme õppekava tunniplaanid. See on aeganõudev ja kergesti
tekib kattumine.

## Ulatus

Üks kasutajateekond: otsinguvorm → otsing → parim aeg ja ruum. Kolm
põhifunktsiooni:

1. ruumigrupid eelisjärjestusega (salvestatavad);
2. võimalikud päevad ja ajavahemikud vormist või CSV-failist;
3. õppekavade ja ainete tundidega kattumise vältimine (ASIO tunniplaanid).

Kontot pole vaja (Supabase'i anonüümne sessioon). Ruumi rakendus ei broneeri,
vaid näitab, kuidas seda teha. Põhivoost väljas on administraatori paneel
(ruumiklasside reeglid, ürituse tüüpide kinnitamine, hoiatuskuupäev).

## Edukriteerium

Korraldaja saab ühe otsinguga ürituse jaoks aja ja ruumi, mis ei kattu ASIO
broneeringute ega valitud õppekavade tundidega ning arvestab ruumide
eelisjärjestust ja osalejate arvu, ilma ASIOt käsitsi läbi vaatamata. Kui
sobivat aega pole, ütleb rakendus seda selgelt.

## Tehnoloogiad

- [Next.js](https://nextjs.org) 16 (App Router, TypeScript)
- [Tailwind CSS](https://tailwindcss.com) 4
- [Supabase](https://supabase.com) (andmebaas, anonüümne sisselogimine)
- [Vercel](https://vercel.com) (deploy)

## Arenduskeskkonna seadistamine

Eeldused: Node.js 24 (vt `.nvmrc`; sobib ka 22.22+) ja npm.

```bash
git clone https://github.com/rakenduste-programmeerimine-2026/Room-finder.git
cd Room-finder
npm install
npm run dev
```

Rakendus avaneb aadressil http://localhost:3000.

### Supabase

Tiimil on **üks ühine hostitud Supabase'i projekt** (Vercel'i preview ja
produktsioon). Kontot kasutaja ei loo: rakendus kasutab Supabase'i anonüümset
sisselogimist, nii et iga brauser saab oma kasutaja ID ja RLS näitab igaühele
ainult tema enda gruppe ja otsinguid. Andmemudel: [`docs/data-model.md`](docs/data-model.md).

#### Ühendamine (iga tiimiliige)

1. Kopeeri `.env.example` → `.env.local`.
2. Küsi andmebaasi rollilt hostitud projekti URL ja **publishable key** ning
   pane need `.env.local`-i (`NEXT_PUBLIC_SUPABASE_URL`,
   `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`). Kohaliku Supabase'i
   (`npx supabase start`, vajab Dockerit) väärtused annab `npx supabase status`.
3. **Secret key (`sb_secret_…`) ega `service_role` võtit ei panda kunagi
   `.env.local`-i, repo'sse ega kliendikoodi.** Seda kasutab ainult serverikood
   keskkonnamuutujast.

#### Andmebaasi skeem

| Tabel          | Sisu                                                                |
| -------------- | ------------------------------------------------------------------- |
| `rooms`        | Ruumide kataloog; kliendid ainult loevad                            |
| `saved_groups` | Kasutaja salvestatud ruumi- ja õppekavagrupid eelisjärjestusega     |
| `searches`     | Otsingu sisendite koopia, staatus ja tulemus (tulemuse kirjutab server) |
| `room_sync_state` | Üks rida: ruuminimekirja viimane sünk ja katse; ainult server (#53) |

Pilveprojektis on praegu **näidisruumid koodidega `DEMO-…`**
([`supabase/seed.sql`](supabase/seed.sql)). Päris ruumide kataloogi toob ASIO
ruuminimekirja sünkroonimine (#54, veel liitmata; andmebaasi pool #53:
`apply_room_sync()`); näidisruume see ei puuduta. Need lülitatakse hiljem
eraldi migratsiooniga välja, kui päris sünk on pilves õnnestunud.

Kui `.env.local` on olemas, loeb rakendus ruume, ürituse tüüpe ja ruumigruppe
päris Supabase'ist ning otsing (#23) käib päris serveri kaudu; ilma selleta jääb
kõik näidisandmetele (stub'idele). Brauser saab anonüümse sessiooni (küpsisena),
kui vorm ruumide nimekirja esimest korda loeb (#40).

Päris otsing vajab serveri saladusi (allpool), kohalikku lahendajat
([Pythoni lahendaja](#pythoni-lahendaja-or-tools)) ja **Eesti IP-aadressi**: ASIO
vastab ainult Eestist. Vercelis (fra1) ebaõnnestub iga otsing ASIO juures, kuni
#107 on tehtud.

#### Serveri saladused (#57)

Serverikood, mis kirjutab seda, mida kliendid ei tohi (otsingu staatus ja
tulemus #23, ruuminimekirja sünk #54), kasutab `createAdminClient()`-i
([`src/lib/supabase/admin.ts`](src/lib/supabase/admin.ts)). See loeb
**secret key'd** muutujast `SUPABASE_SECRET_KEY` ainult serveri keskkonnast:

- **mitte kunagi** `.env.local`-i, repo'sse, `NEXT_PUBLIC_`-muutujasse ega
  kliendikoodi (fail impordib `server-only`'i, nii et kliendikomponendist
  importimine katkestab build'i);
- võti peab algama `sb_secret_`; publishable või vana JWT-võtme lükkab klient
  selge veaga tagasi.

**Kohalikult** võta väärtus `npx supabase status` väljundist (`SECRET_KEY`) ja
anna see ainult selle shelli seansile:

```bash
SUPABASE_SECRET_KEY=sb_secret_… SOLVER_URL=… SOLVER_SECRET=… npx next dev
```

```powershell
$env:SUPABASE_SECRET_KEY="sb_secret_…"; $env:SOLVER_URL="…"; $env:SOLVER_SECRET="…"; npx next dev
```

**Vercelis** (Settings → Environment Variables) seab need andmebaasi roll käsitsi;
see on välisseadistus, mitte repo osa:

| Muutuja | Keskkonnad | Väärtus |
|---|---|---|
| `SUPABASE_SECRET_KEY` | Preview, Production | Hostitud projekti secret key (Supabase → Project Settings → API Keys) |
| `SOLVER_SECRET` (#45) | Preview, Production | Juhuslik pikk saladus (vt [Deploy](#deploy)) |
| `SOLVER_URL` (#45) | – | Vercelis pole vaja: vaikimisi sama deploy'i `https://$VERCEL_URL/api/solve` |
| `ASIO_RELAY_URL` (#107) | Preview, Production | ASIO relee aadress Eestis, nt `https://relay.<domeen>.ee/asio-relay.php`; ASIO vastab ainult Eesti aadressidele. Kohalikult Eestis jäta tühjaks. Vt [`relay/README.md`](relay/README.md) |
| `ASIO_RELAY_SECRET` (#107) | Preview, Production | Sama saladus mis relee hostis, vähemalt 32 baiti (*Sensitive*) |

Deployment Protectioni läbib otsing päisega `x-vercel-protection-bypass`, kui
Vercel annab muutuja `VERCEL_AUTOMATION_BYPASS_SECRET` (vt [Deploy](#deploy)).

#### Administraatorid (#72)

Kõik kasutavad rakendust anonüümselt; ainult adminid logivad `/admin/login`
lehel sisse e-posti ja parooliga. Admin on kasutaja, kelle
`auth.users.raw_app_meta_data` sisaldab `"role": "admin"` (`public.is_admin()`,
`docs/data-model.md` 4.8). Seda saab seada ainult service role, mitte kasutaja ise.

Admini lisamine (pilves dashboard'is, lokaalselt Studios `http://127.0.0.1:54323`):

1. Authentication → Sign In / Providers: **Email** peab olema sees. "Allow new
   users to sign up" jääb sisse, sest anonüümne sisselogimine vajab seda.
2. Authentication → Users → Add user → Create new user: e-post ja parool,
   **Auto Confirm User** sees. E-kirju ei saadeta, SMTP-d pole vaja.
3. SQL Editor:

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role":"admin"}'
   where email = '<admini e-post>';
   ```

4. Admin logib sisse (või uuesti sisse), sest roll jõuab JWT-sse sisselogimisel.
   Rolli äravõtmine (`raw_app_meta_data - 'role'`) mõjub hiljemalt tunni pärast,
   kui token uueneb.

Paroole ega e-posti aadresse ei panda repo'sse.

#### Uus migratsioon

1. Loo fail `supabase/migrations/<YYYYMMDDHHMMSS>_<kirjeldus>.sql`
   (nt `npx supabase migration new add_x`). Olemasolevaid migratsioone, mis on
   juba pilve rakendatud, ei muudeta – tee uus.
2. Lisa testid kausta `tests/db/` (piirväärtused, RLS) ja käivita `npm test`.
3. Skeemi muudatused käivad ainult migratsioonidena ja läbi PR-i; Supabase'i
   dashboard'is otse muudatusi ei tehta.

#### Migratsioonide rakendamine pilve (andmebaasi roll)

Enne PR-i liitmist, sest liitmine deploy'b:

```bash
npx supabase login
npm run db:link                     # vali tiimi projekt
npm run db:push -- --include-seed   # migratsioonid + DEMO-ruumid (seed on idempotentne)
npm run db:types                    # uuendab src/lib/supabase/database.types.ts
```

#### Andmebaasi testid

`npm test` käivitab ka `tests/db/` testid: need rakendavad kõik migratsioonid
ja seed'i PGlite'is (Postgres mälus, `tests/db/supabase-stub.sql` asendab
Supabase'i rolle ja `auth.uid()`). Dockerit ega päris Supabase'i pole vaja;
testid jooksevad ka CI-s.

Vitestil on kaks projekti (`vitest.config.mts`): `unit` (jsdom) ja `db` (node).
`db` projekti kuuluvad `tests/db/**/*.test.ts` ja `src/**/*.db.test.ts`, seega
nimeta PGlite'i kasutav test väljaspool `tests/db/` kujul `*.db.test.ts`. `db`
jookseb pärast `unit`-it, kuni nelja töölisega, et PGlite'i käivitus ei aeguks
(#46). Ühte projekti saab käivitada nii: `npx vitest run --project db`.

### Pythoni lahendaja (OR-Tools)

Aja ja ruumi valib Google OR-Tools CP-SAT failis `api/solve.py` – projekti ainus
Python ([`docs/matching/solver.md`](docs/matching/solver.md)). `npm test` käivitab selle
lepingutesti, mis **ebaõnnestub ilma Pythoni ja OR-Toolsita**. Seadista üks kord:

```bash
py -3.14 -m venv .venv          # macOS/Linux: python3.14 -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # macOS/Linux: .venv/bin/python
```

Test leiab Pythoni järjekorras: keskkonnamuutuja `SOLVER_PYTHON`, siis `.venv`, siis
`python3`. CI paigaldab Pythoni ise.

Kohalikuks otsinguks (#23) `next dev` Pythoni funktsiooni ei käivita. Lahendaja käib
eraldi HTTP-serverina (`SOLVER_URL=http://127.0.0.1:8765`):

```bash
SOLVER_SECRET=local-only .venv/Scripts/python -c "import sys; sys.path.insert(0, 'api'); from http.server import HTTPServer; import solve; HTTPServer(('127.0.0.1', 8765), solve.handler).serve_forever()"
```

## Deploy

Vercel'i deploy'd teeb GitHub Actions Vercel CLI-ga
([`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)). Vercel'i
projektil Git-ühendust pole (`vercel.json`: `git.deploymentEnabled: false`).
Mõlemad keskkonnad kasutavad hostitud Supabase'i projekti.

- **Preview:** iga PR `main`-i (sellest repost, mitte fork'ist) ehitatakse ja
  deploy'takse. URL on PR-is "Deployments" all (keskkond *Preview*). Preview'd
  on Vercel'i Deployment Protectioni taga.
- **Production:** iga push `main`-i deploy'takse pärast seda, kui CI on sama
  commit'i peal läbinud, aadressile https://room-finder-orpin.vercel.app.
  Merge `main`-i on seega deploy.

Build ehitab ka Pythoni lahendaja (`api/solve.py`) Vercel'i funktsiooniks
`.python-version`-i ja `requirements.txt`-i järgi; selleks on vaja Pythonit ja `uv`-d.

**GitHubi secret'id** (Settings → Secrets and variables → Actions):
`VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID`.

**Vercel'i env-muutujad** (Production ja Preview):

| Muutuja | Tüüp |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Config |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Config |
| `SUPABASE_SECRET_KEY` | Secret |
| `SOLVER_SECRET` | Secret (#45) |

`NEXT_PUBLIC_`-muutujad pannakse build'i sisse, seega nende muutmine vajab uut
deploy'd. Serveri saladuste kohta vt [Serveri saladused](#serveri-saladused-57).

**Lahendaja Vercelis (#45).** Kõik funktsioonid jooksevad regioonis `fra1`
(Supabase on Frankfurdis); `api/solve.py` ja otsingu route'i `maxDuration` on 300 s
(Hobby maksimum; route'il seatud koodis). Otsing kutsub sama deploy'i `/api/solve`-i:

- `SOLVER_URL` pole Vercelis vaja: kui see puudub, on aadress
  `https://$VERCEL_URL/api/solve` (sama deploy, sama versioon). Kohalikult tuleb
  `SOLVER_URL` anda nagu varem.
- `SOLVER_SECRET` peab olema sama Node'i ja Pythoni poolel; lahendaja keeldub
  ilma selleta (401). Ainult serveris, mitte kunagi `NEXT_PUBLIC_`-nimega.
  Genereeri üks kord ja pane Vercelisse tüübiga *Sensitive* (Production ja Preview):

  ```bash
  openssl rand -base64 48
  ```

  ```powershell
  $b = New-Object byte[] 48; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); [Convert]::ToBase64String($b)
  ```

- Deployment Protection: lülita sisse Settings → Deployment Protection →
  **Protection Bypass for Automation**. Vercel seab siis ise muutuja
  `VERCEL_AUTOMATION_BYPASS_SECRET` ja otsing saadab selle päises
  `x-vercel-protection-bypass`. Ilma selleta ei jõua päring kaitstud
  deploy'l lahendajani, vaid saab vastuseks Vercel'i sisselogimislehe.

## Skriptid

| Käsk                    | Mida teeb                         |
| ----------------------- | --------------------------------- |
| `npm run dev`           | Arendusserver                     |
| `npm run build`         | Produktsiooni build               |
| `npm run start`         | Käivitab buildi                   |
| `npm run lint`          | ESLint                            |
| `npm run typecheck`     | TypeScripti tüübikontroll         |
| `npm test`              | Testid (Vitest, alati `TZ=UTC`)   |
| `npm run test:watch`    | Testid jälgimisrežiimis           |
| `npm run test:coverage` | Testid koos katvuse raportiga     |
| `npm run db:link`       | Seob Supabase CLI hostitud projektiga |
| `npm run db:push`       | Rakendab migratsioonid hostitud andmebaasile |
| `npm run db:types`      | Genereerib andmebaasi TypeScripti tüübid |

## Tiimi reeglid

- **Ainult UTC aeg.** Andmebaasis hoitakse aegu tüübiga `timestamptz`, testid
  ja CI jooksevad `TZ=UTC` all. Kohalikku aega näidatakse ainult kasutajaliideses.
- **Kasutajakontosid ei ole.** Kasutaja tuvastatakse Supabase'i anonüümse
  sisselogimisega.
- **Saladused ei lähe repo'sse.** `.env.local`-i ega Supabase'i secret key'd ei
  commitita kunagi. `.env.local`-i läheb ainult publishable key;
  `.env.example` on näidis.

## Töövoog

- Iga töö algab **issue'st**. Haru nimi: `<tüüp>/<issue-nr>-<lühikirjeldus>`,
  nt `feat/12-room-groups`.
- Commitid järgivad [Angular commit convention](https://github.com/angular/angular/blob/main/contributing-docs/commit-message-guidelines.md)'it:
  `feat(db): add room groups table`, sõnumi lõpus `Refs #12` või `Closes #12`.
- `main`-i **ei pushita kunagi** otse – kõik läheb läbi pull requesti.
- PR-id lähevad `main`-i ja vajavad vähemalt **ühe teise tiimiliikme
  ülevaatust**. Oma PR-i ei liida keegi ise.

## Rollid

| Roll               | Vastutus                                                        |
| ------------------ | --------------------------------------------------------------- |
| Database & Quality | Supabase (tabelid, migratsioonid, RLS, seed), testid, CI, Vercel |
| Backend            | ASIO kraapija, aja ja ruumi sobitamine                          |
| Frontend           | Kasutajaliides                                                  |
