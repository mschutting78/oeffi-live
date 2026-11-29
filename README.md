# Öffi Live

Echtzeit-Abfahrten, -Ankünfte und Verbindungen für Bahn, Bus und Straßenbahn in Österreich
(getestet v. a. Kärnten und Steiermark). Läuft als Web-App im Browser und lässt sich am Handy
auf den Startbildschirm legen.

**Funktionen**
- Abfahrts-/Ankunftstafel je Haltestelle mit Verspätung, Ausfällen, Gleis-/Steigwechsel, Störungsmeldungen
- Verbindungssuche A → B mit Umstiegen, Zwischenhalten, Echtzeit, früher/später blättern
- Favoriten (Haltestellen und Strecken) mit Live-Vorschau auf der Startseite, Aktualisierung alle 30 s
- Haltestellen in der Nähe (Standort)
- Favoriten per Link an Freunde weitergeben
- Favoriten werden **nur lokal im Browser** gespeichert, es gibt keine Benutzerkonten und keine Datenbank

## Aufbau

```
Browser (GitHub Pages, Ordner docs/)  →  Cloudflare Worker (worker/worker.js)  →  ÖBB-Fahrplanauskunft
```

Der Worker ist nötig, weil die ÖBB-Schnittstelle keine direkten Browser-Anfragen erlaubt (CORS).
Er lässt nur lesende Fahrplan-Abfragen durch.

| Ordner | Inhalt |
|---|---|
| `docs/` | die Web-App (wird von GitHub Pages ausgeliefert) |
| `worker/worker.js` | Proxy für Cloudflare Workers |
| `dev/dev-server.ps1` | lokaler Testserver (ersetzt Worker + Pages beim Entwickeln) |

## Lokal testen

```powershell
powershell -ExecutionPolicy Bypass -File dev\dev-server.ps1
```
Danach im Browser `http://localhost:8787` öffnen. Beenden mit Strg+C.

## Veröffentlichen (einmalig, ca. 15 Minuten)

### 1. Cloudflare Worker anlegen (kostenlos)
1. Auf <https://dash.cloudflare.com/sign-up> einen kostenlosen Account anlegen.
2. Links **Workers & Pages** → **Create** → **Create Worker**.
3. Name: `oeffi-live` → **Deploy** (der Beispielcode wird gleich ersetzt).
4. **Edit code** → den gesamten Inhalt durch `worker/worker.js` ersetzen → **Deploy**.
5. Die Adresse notieren, z. B. `https://oeffi-live.DEINNAME.workers.dev`.
   Test: Diese Adresse im Browser öffnen, sie sollte `{"ok":true,...}` anzeigen.

### 2. GitHub-Repository anlegen
1. Auf GitHub **New repository** → Name `oeffi-live` → **Public** → **Create**.
2. Alle Dateien dieses Ordners hochladen („uploading an existing file“ oder per git):
   ```powershell
   git init
   git add .
   git commit -m "Öffi Live"
   git branch -M main
   git remote add origin https://github.com/DEINNAME/oeffi-live.git
   git push -u origin main
   ```
3. Im Repo: **Settings** → **Pages** → Source **Deploy from a branch** → Branch `main`, Ordner `/docs` → **Save**.
4. Nach 1–2 Minuten ist die App unter `https://DEINNAME.github.io/oeffi-live/` erreichbar.

### 3. App mit dem Worker verbinden
1. In `docs/config.js` die Zeile `WORKER_URL` auf die Worker-Adresse setzen, **mit `/api` am Ende**:
   `const WORKER_URL = 'https://oeffi-live.DEINNAME.workers.dev/api';`
2. Änderung committen und pushen (oder auf GitHub direkt bearbeiten).

### 4. Zugriff auf deine Seite beschränken (empfohlen)
Im Cloudflare-Dashboard → Worker `oeffi-live` → **Settings** → **Variables and Secrets** → **Add**:
- Name: `ALLOWED_ORIGINS`
- Wert: `https://DEINNAME.github.io`

Damit können fremde Webseiten deinen Worker nicht mitbenutzen.

### 5. Am Handy installieren
Seite öffnen → Android/Chrome: Menü **⋮ → Zum Startbildschirm hinzufügen** ·
iPhone/Safari: **Teilen → Zum Home-Bildschirm**.

## Gut zu wissen
- **Inoffizielle Schnittstelle:** Die ÖBB-Fahrplanauskunft ist nicht offiziell für Fremd-Apps freigegeben.
  Sie kann sich jederzeit ändern oder gesperrt werden. Dann wären die Zugangsdaten in `worker/worker.js`
  (`HAFAS_BASE`) anzupassen, oder man steigt auf die offizielle VAO-API (mit API-Key) um.
- **Kostenlimits:** Cloudflare Free erlaubt 100.000 Anfragen pro Tag, das reicht für dich und einige Freunde problemlos.
  Die App aktualisiert nur, während sie sichtbar ist.
- **Updates:** Nach Änderungen an den Dateien in `docs/` in `docs/sw.js` die Versionsnummer (`oeffi-live-v1`) erhöhen,
  damit installierte Apps die neue Version sicher laden.
- Alle Angaben ohne Gewähr.
