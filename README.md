# Öffi Live

Echtzeit-Abfahrten, -Ankünfte und Verbindungen für Bahn, Bus und Straßenbahn in Österreich
(getestet v. a. Kärnten und Steiermark). Läuft als Web-App im Browser und lässt sich am Handy
installieren.

**Adresse:** <https://oeffi.schutting.win> (zusätzlich weiterhin <https://mschutting78.github.io/oeffi-live/>)

**Funktionen**
- Abfahrts-/Ankunftstafel je Haltestelle mit Verspätung, Ausfällen, Gleis-/Steigwechsel, Störungsmeldungen
- Antippen einer Abfahrt zeigt die nächsten Halte mit Live-Zeiten
- Verbindungssuche A → B mit Umstiegen, Zwischenhalten, Echtzeit, früher/später blättern
- Verbindung teilen: als Bild (Canvas, z. B. für WhatsApp) oder als Kurzlink `/v/…` mit Vorschau-Karte,
  der genau diese Verbindung live öffnet (Vorschau erzeugt der Worker, Bild: `docs/og-image.png`)
- „Ich fahre mit“: Anzeige wie im Railjet (Uhr, nächster Halt, Live-Ankunft, Umstieg mit Umstiegszeit,
  Vibration vor dem Ausstieg) – aus dem ÖBB-Fahrtverlauf, ohne Zug-WLAN; als Link `/f/…` teilbar
  („Bin unterwegs“, Vorschau-Karte vom Worker)
- Wagenreihung & Auslastung je Wagen (Klasse, Ausstattung, Sektoren am Bahnsteig, Auslastungsprognose) – Daten wie in
  der ÖBB-Live-App, über den Worker (`/api/formation` → `live.oebb.at`)
- „In welchem Zug sitze ich?“: GPS-Standort mit den berechneten Zugpositionen (`JourneyGeoPos`) vergleichen,
  passenden Zug auswählen und direkt die Zug-Anzeige starten
- Favoriten in den Gruppen Stationen und Verbindungen, mit Rückfahrt und alternativem Startpunkt
- Haltestellen in der Nähe (Standort)
- Favoriten per Link teilen; Konto-Synchronisierung für freigeschaltete Konten
- Hell-/Dunkelmodus, Vollbild, automatische Updates

## Aufbau

```
Browser ──► Cloudflare Worker (oeffi.schutting.win) ──► GitHub Pages (App-Dateien aus docs/)
                     │                              └─► ÖBB-Fahrplanauskunft (HAFAS)
                     └─ /me (Cloudflare Access) ──► Cloudflare KV (Favoriten)
```

| Ordner / Datei | Inhalt |
|---|---|
| `docs/` | die Web-App (HTML, CSS, JavaScript) – wird von GitHub Pages ausgeliefert |
| `worker/worker.js` | Cloudflare Worker: App-Auslieferung, Fahrplan-Proxy, Konto-Sync |
| `worker/wrangler.toml` | Worker-Konfiguration (Domain, KV-Speicher, Variablen bleiben erhalten) |
| `worker/package.json` | eigenes Wrangler (Cloudflare-Kommandozeilen-Tool) für dieses Projekt |
| `dev/dev-server.ps1` | lokaler Testserver |

## App ändern und veröffentlichen
1. Dateien in `docs/` ändern. In `docs/app.js` `APP_VERSION` und in `docs/sw.js` `CACHE` gemeinsam hochzählen.
   Versionsschema **Haupt.Neben**: kleine Änderung (Text, Optik, Fehlerbehebung) → Nebenversion (`24.1` → `24.2`);
   große Änderung (neue Funktion, Umbau) → neue Hauptversion (`24.2` → `25`).
2. `git commit` und `git push` – nach ca. 30 Sekunden ist die neue Version auf beiden Adressen online.
   Installierte Apps holen sie sich beim nächsten Öffnen selbst.

## Worker veröffentlichen
Nur nötig, wenn `worker/worker.js` oder `worker/wrangler.toml` geändert wurde. In PowerShell:

```powershell
cd D:\Claude\oeffi-live\worker
```

```powershell
npm run deploy
```

Weitere Befehle (im selben Ordner):
- `npm run check` – Probelauf ohne Hochladen
- `npm run logs` – Live-Protokolle des Workers
- `npm run dev` – Worker lokal starten

Einmalig nach dem Herunterladen des Projekts: `npm install` im Ordner `worker`.

**Variablen** (im Cloudflare-Dashboard beim Worker `oeffi-live`, werden beim Deploy nicht überschrieben):
`ALLOWED_ORIGINS`, `ACCESS_TEAM`, `ACCESS_AUD`, `SYNC_EMAILS`.

## Lokal testen

```powershell
powershell -ExecutionPolicy Bypass -File D:\Claude\oeffi-live\dev\dev-server.ps1
```

Danach im Browser `http://localhost:8787` öffnen. Beenden mit Strg+C.

## Gut zu wissen
- **Inoffizielle Schnittstelle:** Die ÖBB-Fahrplanauskunft ist nicht offiziell für Fremd-Apps freigegeben.
  Sie kann sich jederzeit ändern. Dann wären die Zugangsdaten in `worker/worker.js` (`HAFAS_BASE`) anzupassen.
- **Kostenlimits:** Cloudflare Free erlaubt 100.000 Anfragen pro Tag.
- **Zwischenspeicher:** Der Worker holt die App-Dateien bewusst ohne Cloudflare-Cache, damit Updates sofort ankommen.
- Alle Angaben ohne Gewähr.
