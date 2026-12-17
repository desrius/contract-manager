# Contract Manager

Private Vertragsverwaltung für die IMANTAS-Plattform. Jeder angemeldete Benutzer sieht seine
eigenen sowie ausdrücklich mit ihm geteilten Verträge, Fristen und Dokumente. Anmeldung und
App-Shell werden durch die zentralen `@desrius`-Pakete bereitgestellt.

## Umfang des ersten Produkts

- Dashboard mit aktiven Verträgen, monatlichen/jährlichen Kosten und anstehenden Fristen
- Verträge mit Anbieter, Vertragsnummer, Kategorie, Status und Notizen
- Start-, End- und Kündigungsdaten, Kündigungsfrist und automatische Verlängerung
- Monatliche, quartalsweise, jährliche und einmalige Kosten in EUR, USD, GBP oder CHF
- Freie Erinnerungsabstände, globale E-Mail-Einstellungen und täglicher Versand über Resend
- Sichere PDF-, Bild- und Textdokumente in Cloudflare R2
- Einzel- und Sammelfreigaben mit `owner`, `editor` und `viewer`
- E-Mail-Einladungen, Annahme, Rollenänderung und Widerruf
- Suche, Status-/Kategoriefilter und CSV-Export
- Responsive, deutsche Oberfläche und zentraler IMANTAS App-Shell

Das entspricht dem etablierten Kern moderner Contract Manager: zentrales Repository, Suche,
Kosten- und Statusübersicht, Laufzeit- und Kündigungsdaten, Dokumente sowie automatische
Erinnerungen vor echten Kündigungsfristen. Die Produktrecherche vom 16. Dezember 2026 beruht
unter anderem auf:

- [Conga: Contract Management Tools](https://conga.com/resources/blog/contract-management-tools)
- [SoftwareCompare: Contract Management Software](https://www.softwarecompare.net/comparison/best-contract-management-software)
- [Lumipact Personal Contract Tracker](https://lumipact.com/personal-contract-tracker)

## Architektur

- React 19 und Vite für die Oberfläche
- Hono auf Cloudflare Workers für die API
- Cloudflare D1 für nutzergebundene Metadaten
- Cloudflare R2 für Dokumente
- Cloudflare Cron Triggers für tägliche E-Mail-Erinnerungen
- Zentrale Better-Auth-Anmeldung mit kurzlebigen JWTs
- Resend für transaktionale Reminder-E-Mails

Alle Datenbankabfragen werden serverseitig mit der Plattform-Benutzer-ID und der wirksamen
Vertragsrolle eingeschränkt. Der Browser speichert weder Session- noch Access-Tokens im
`localStorage`. Konzept, Berechtigungsmodell und weiterer Plan sind in
[`SHARING.md`](SHARING.md) dokumentiert.

## Voraussetzungen

- Node.js 22 oder neuer
- pnpm 10
- Cloudflare-Konto und Wrangler
- GitHub-Token mit `read:packages` für die privaten `@desrius/*`-Pakete
- Verifizierter Resend-Absender

## Lokal entwickeln

```bash
export NODE_AUTH_TOKEN=github_personal_access_token
pnpm install
cp .dev.vars.example .dev.vars
```

Cloudflare-Ressourcen lokal benennen bzw. zuerst anlegen:

```bash
pnpm exec wrangler d1 create contract-manager-db
pnpm exec wrangler r2 bucket create contract-manager-documents
pnpm db:migrate
```

Trage die reale D1-ID in `wrangler.toml` ein. Starte den zentralen Auth-Service separat unter
`http://localhost:8788`, dann Frontend und Worker in zwei Terminals:

```bash
pnpm dev:worker
pnpm dev
```

Die Oberfläche läuft unter `http://localhost:5173` und leitet `/api` an den Worker auf Port 8787.

## E-Mail-Erinnerungen

Der Cron Trigger läuft täglich um 07:00 UTC. Er prüft aktive Verträge und versendet die pro Vertrag
gewählten Erinnerungen. Ein Eintrag in `reminder_log` verhindert doppelte Mails bei erneuten
Cron-Ausführungen.

Produktionsgeheimnisse werden nicht in `wrangler.toml` gespeichert:

```bash
pnpm exec wrangler secret put RESEND_API_KEY
pnpm db:migrate:remote
pnpm deploy
```

`REMINDER_FROM` muss zu einer bei Resend verifizierten Domain gehören.

## Prüfung

```bash
pnpm typecheck
pnpm build
```

## Datenschutz

Vertragsdokumente liegen in einem privaten R2-Bucket. Die API gibt ausschließlich Objekte mit
Eigentümer-, Sammel- oder Vertragsfreigabe aus, verwendet keine öffentlichen R2-URLs und versendet
Erinnerungen nur an die gespeicherte Konto-/Erinnerungsadresse des Eigentümers. Vor einem
öffentlichen Start sind automatisierte Cross-Tenant-Tests, rechtlicher Datenschutzhinweis,
Aufbewahrungsfristen und ein Datenexport-/Löschprozess produktseitig zu ergänzen.

