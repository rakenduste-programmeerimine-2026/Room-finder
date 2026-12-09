# ASIO relay (#107)

ASIO (`asio.tlu.ee`) answers only Estonian addresses, and Vercel runs in Frankfurt. So on Vercel the app sends its ASIO requests to this relay, a single PHP file on a host in Estonia, and the relay forwards them. Locally in Estonia nothing changes: without `ASIO_RELAY_URL` the app asks ASIO directly.

```
Vercel (fra1) --HTTPS + secret--> asio-relay.php (host in Estonia) --HTTPS--> asio.tlu.ee
```

- `asio-relay.php`: the relay. It always forwards to ASIO's guest calendar and takes only the query string, so it's never an open proxy. It passes on the app's User-Agent. It passes ASIO's status, `Content-Type`, `Retry-After` and raw bytes on unchanged, and logs nothing. Its header comment lists its own error answers.
- `asio-relay.config.example.php`: the settings file to copy **outside** the web root on the host.
- The app's side: `src/lib/asio/http.ts` (`relayFromEnv`, `requestTarget`).
- Tests: `tests/relay/asio-relay.test.ts`, run with `npm run test:relay` (needs PHP locally, or a deployed relay; see below).

## ⚠️ Rules (#107)

- Don't run Claude Code on the host, and don't give it SSH or any other access to it.
- Never paste the secret, passwords or SSH keys into Claude (web or Claude Code).
- Keep the secret on the host, in Vercel and in your password manager only, never in the repository. Do steps 3 and 5 in a plain terminal, **not inside Claude Code**: its deny rules (`.claude/settings.json`) only stop it reading or editing `asio-relay.config.php`, not your shell's variables. `asio-relay.config.php` is git-ignored.

## Setting it up on Zone.ee

Zone's cheapest plan, **Starter**, is technically enough if Zone confirms step 1. Facts as of 2026-12-08:
- Price: €9.95/month billed yearly or €11.95 monthly, excluding VAT. Prices change on 1 January 2027.
- PHP 8.2+ is included free, along with free Let's Encrypt HTTPS and SSH.
- No trial, but "30-day money back".
- You need your own domain or subdomain.

### 1. Ask Zone before paying

Neither point is on Zone's website:

> Hello! Before ordering the Starter web hosting plan, two questions: (1) Are the Starter plan's servers in Estonia, with Estonian IP addresses? (2) May PHP scripts make outgoing HTTPS requests with cURL to another website (no firewall or allowlist)? Can a PHP file read a settings file placed one folder above the web root? Thank you!

If either answer is no, use another Tallinn host and check the same points. The relay runs on any PHP 7.4+ host with cURL.

### 2. Order, then check that ASIO accepts Zone's address (within the 30 days)

1. Order Starter and point a domain or subdomain at it, for example `relay.<your-domain>.ee`. Turn on Let's Encrypt HTTPS for it in Zone's control panel.
2. Over SSH on the host (yourself, not Claude Code), ask ASIO once for the room list:
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" "https://asio.tlu.ee/asio/kalenterit2/index.php?kt=tila&laji=%25%7C%7C%25&guest=intranet%2Ftu&lang=est"
   ```
   - **200**: ASIO accepts Zone. Continue.
   - **403, a timeout or anything else**: ASIO blocks Zone. Ask for the refund and record it in #107.

### 3. Make the secret (on your own machine)

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

The relay refuses secrets shorter than 32 bytes. Keep it in your password manager. You need it in step 4 and in step 6.

### 4. Upload the relay

On the host (Zone's file manager, SFTP or SSH):

1. Put `asio-relay.php` in the domain's **web root** (the folder that serves the website, often `htdocs` or `public_html`).
2. In the folder **one level above** the web root, create `asio-relay.config.php` from `asio-relay.config.example.php` and paste the secret into `'secret' => '…'`.
   - If the host's web root has a different layout, set the environment variable `ASIO_RELAY_CONFIG` to the config file's full path, or `ASIO_RELAY_SECRET` to the secret, in the host's settings.
3. Choose PHP 8.2 or newer for the domain (free on Zone; older versions cost extra).
4. Check from your browser:
   - `https://relay.<your-domain>.ee/asio-relay.php` answers **401 wrong-secret**. That's correct.
     - If it answers **500 not-configured**, it can't read the settings file or the secret is too short.
   - `https://relay.<your-domain>.ee/asio-relay.config.php` must **not** exist (404). If it shows anything, the file is inside the web root: move it.

### 5. Test the relay from your machine

```bash
ASIO_RELAY_TEST_URL=https://relay.<your-domain>.ee/asio-relay.php ASIO_RELAY_TEST_SECRET=<secret> npm run test:relay
```

PowerShell:

```powershell
$env:ASIO_RELAY_TEST_URL="https://relay.<your-domain>.ee/asio-relay.php"; $env:ASIO_RELAY_TEST_SECRET="<secret>"; npm run test:relay
```

This checks that wrong secrets and POST are refused, and reads ASIO's room list once through the relay. It proves the most when run from outside Estonia, for example over a mobile hotspot with a VPN to another country.

### 6. Connect Vercel

In Vercel → Settings → Environment Variables, for **Production and Preview**, type **Sensitive**:

| Variable | Value |
|---|---|
| `ASIO_RELAY_URL` | `https://relay.<your-domain>.ee/asio-relay.php` (no query string) |
| `ASIO_RELAY_SECRET` | the secret from step 3 |

Then redeploy, because variables apply to new deployments only.

### 7. Check on a preview deployment

1. Refresh the room list on the form.
2. Open the curriculum catalogue.
3. Run one search for a room you know is free.

Each should work. If something fails:
- **A search** shows:
  - "Ühendus ASIOga on valesti seadistatud" ("the ASIO connection is set up wrongly") when the relay refused the app. The secret in Vercel and on the host differ, `ASIO_RELAY_SECRET` is missing, or `ASIO_RELAY_URL` isn't `https://`.
  - "ASIO ei vasta praegu" ("ASIO isn't answering right now") when the relay or ASIO didn't answer. Check step 4.4.
- **The room-list refresh and the catalogue** show only a general error. The cause (relay refused, or relay not answering) is in Vercel's function logs.

### 8. Measure (performance-analyst, #107)

Record the results in #107:
1. Time per page through the relay against straight from Zone to ASIO. About 20 samples, few resources, at least 10 s between requests.
2. ASIO's own p50/p99 response time for a week page, the room list and a catalogue tab.
3. Whether Zone gzips the relay's answers.
4. Where Zone starts refusing parallel requests (503/508). Test against a harmless address, not ASIO.
5. One full search with an empty cache: rounds and total ASIO time against the 240 s deadline.

## Day to day

- **Change the secret:** make a new one (step 3), put it on the host and in Vercel, then redeploy. Do this if it might have leaked, and when someone with access leaves the team.
- **Turn the relay off:** remove `ASIO_RELAY_URL` in Vercel and redeploy. Production then can't reach ASIO again, as before #107.
- **If TLU IT grants direct access** (#107): remove both variables and cancel the host.

## Timeouts

The app sends `X-Asio-Relay-Timeout-Ms`, which is its own timeout minus 500 ms (search 14.5 s, catalogue 7.5 s). The relay waits for ASIO that long, clamped to 1–14 s, so it always answers 504 before the app gives up. The connection timeout to ASIO is a fixed 3 s.

## Running the relay's tests locally

`npm run test:relay` starts the relay with PHP's built-in server in front of a stand-in ASIO. It needs one of these:
- PHP 7.4+ with cURL on the `PATH`, or the path in `RELAY_PHP`;
- Docker, with `RELAY_PHP_DOCKER=php:8.3-cli` (the official image, about 160 MB).

It fails, never skips, without either. `npm test` and CI leave these tests out. Tested on PHP 8.3 (Docker); the code avoids syntax newer than PHP 7.4.
