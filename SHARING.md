# Vertragsfreigaben: Konzept und Umsetzung

## Ziel

Vertragsbesitzer können einen einzelnen Vertrag oder alle aktuellen und zukünftigen Verträge ihres
Kontos mit einer anderen Person teilen. Für jede Freigabe wird festgelegt, ob die Person nur lesen
oder auch bearbeiten darf. Freigaben sind kein öffentlicher Link und setzen ein IMANTAS-Konto mit
der eingeladenen E-Mail-Adresse voraus.

## Orientierung an etablierten Produkten

Google Drive modelliert Berechtigungen als Beziehungen zwischen Ressourcen und Personen bzw.
Gruppen. Die Rollen reichen vom Viewer über den Editor bis zum Eigentümer; für Ordner geerbte
Rechte können durch spezifischere Rechte ergänzt werden. Notion verwendet ebenfalls
personenbezogene Einladungen und unterscheidet View-, Edit- und Full-Access-Rechte. Gäste werden
per E-Mail an einen konkreten Bereich oder eine konkrete Seite eingeladen und benötigen einen
eigenen Account.

Der gewählte Ansatz folgt deshalb vier verbreiteten Regeln:

- explizite ACL-Einträge statt Rollenflags in einem Vertrag
- `owner`, `editor` und `viewer` als klein verständliches Rollenmodell
- Einladungen per E-Mail mit Annahme durch das passende Konto
- die wirksamste Berechtigung gewinnt, wenn Direkt- und Sammelfreigabe kombiniert werden

Quellen:

- [Google Drive: Share files, folders, and drives](https://developers.google.com/workspace/drive/api/guides/manage-sharing)
- [Google Drive: Roles and permissions](https://developers.google.com/workspace/drive/api/guides/ref-roles)
- [Notion: Sharing and permissions](https://www.notion.com/help/sharing-and-permissions)
- [Google Zanzibar](https://storage.googleapis.com/gweb-research2023-media/pubtools/5068.pdf)
  als Referenz für das relationale `(Person, Beziehung, Ressource)`-Berechtigungsmodell

Eine globale Zanzibar- oder ReBAC-Plattform ist für den aktuellen Umfang nicht erforderlich. Das
Datenmodell bleibt jedoch auf denselben Beziehungen aufgebaut und kann später in einen zentralen
Autorisierungsdienst überführt werden.

## Rollen

| Aktion | Eigentümer | Bearbeiter | Betrachter |
|---|---:|---:|---:|
| In Liste, Übersicht und Dashboard sehen | Ja | Ja | Ja |
| Vertragsdetails lesen | Ja | Ja | Ja |
| Dokumente ansehen | Ja | Ja | Ja |
| Vertrag und Erinnerungen bearbeiten | Ja | Ja | Nein |
| Dokumente hinzufügen oder löschen | Ja | Ja | Nein |
| Vertrag erstellen | Ja | Nein | Nein |
| Vertrag löschen | Ja | Nein | Nein |
| Freigaben verwalten | Ja | Nein | Nein |

## Freigabebereiche

### Einzelvertrag

Die Einladung enthält die Vertrags-ID. Sie gewährt Zugriff genau auf diesen Vertrag und seine
Dokumente.

### Alle Verträge

Die Einladung hat keine Vertrags-ID. Sie gilt als Beziehung zum vollständigen Vertragsbestand des
Eigentümers, also für aktuelle und später angelegte Verträge. Eine Sammelfreigabe erlaubt bewusst
nicht das Anlegen oder Löschen von Verträgen; das bleibt Eigentümern vorbehalten.

### Mehrere Freigaben

Wenn eine Person durch eine Sammelfreigabe `viewer` und für einen einzelnen Vertrag `editor`
erhält, gilt für diesen Vertrag `editor`, sonst `viewer`. Damit entspricht die Auswertung dem
etablierten Prinzip der breitesten tatsächlich gewährten Rechte.

## Datenmodell

`contract_share_invitations` speichert:

- Eigentümer (`owner_id`)
- optionalen Einzelvertrag (`contract_id`, sonst Sammelfreigabe)
- normalisierte Einladungs-E-Mail
- angenommene interne Benutzer-ID
- Rolle (`viewer` oder `editor`)
- Status (`pending`, `accepted`, `declined`, `revoked`)
- Erstellungs-, Annahme- und Einladungsablaufdatum

Der Ablauf nach 30 Tagen gilt nur für die Annahme der Einladung. Eine angenommene Freigabe bleibt
aktiv, bis sie der Eigentümer widerruft.

## Sicherheitsentscheidungen

1. Alle schreibenden Endpunkte prüfen die wirksame Rolle serverseitig.
2. Dokumentzugriffe werden über den Vertrag und nicht über den bisherigen Dokumentbesitzer
   autorisiert. Auch R2 bleibt privat.
3. Nicht angemeldete Benutzer und unbekannte Vertrags-IDs erhalten keine Metadaten.
4. Die E-Mail der angemeldeten Person muss exakt der normalisierten Einladungs-E-Mail entsprechen.
5. Der Einladungslink ist kein allgemein gültiges Berechtigungstoken; die Annahme benötigt das
   passende Konto.
6. Widerruf und Rollenänderung wirken bei der nächsten Anfrage.
7. Nur Eigentümer dürfen löschen, teilen oder Personen entfernen.
8. Erinnerungs-E-Mails gehen weiterhin nur an die gespeicherte Adresse des Eigentümers. Eine
   Freigabe verändert keine privaten Reminder-Einstellungen.

## API

```text
GET    /api/contracts
GET    /api/contracts/:id/documents
POST   /api/contracts/:id/documents
GET    /api/documents/:id
DELETE /api/documents/:id

GET    /api/shares[?contractId=<id>]
POST   /api/shares
PATCH  /api/shares/:id
DELETE /api/shares/:id

GET    /api/invitations
POST   /api/invitations/:id/accept
POST   /api/invitations/:id/decline
```

## Umsetzungsplan

### Phase 1 – Sichere Grundlage (umgesetzt)

- Schema für Einzel- und Sammelfreigaben
- Owner/Editor/Viewer-Autorisierung in allen Vertrags- und Dokument-Endpunkten
- Einladung, Annahme, Ablehnung, Rollenänderung und Widerruf
- E-Mail-Versand über den vorhandenen Resend-Anschluss

### Phase 2 – Bedienoberfläche (umgesetzt)

- „Alle teilen“-Dialog
- Teilen eines einzelnen Vertrags
- Eingeladene Personen, Status und Linkkopie
- Schutz von Bearbeitungsaktionen für Viewer
- Anzeige und Annahme eingehender Einladungen

### Phase 3 – Härten und beobachten (nächste Iteration)

- Automatisierte Cross-Tenant- und Rechte-Tests für API und R2
- Audit-Log für Freigabe, Rollenänderung und Widerruf
- Rate-Limit und E-Mail-Missbrauchsschutz für Einladungen
- Hinweis bei abgelaufenen Einladungen und Funktion zum erneuten Einladen
- Optional: Einladungen erst nach zusätzlicher Identitäts-/E-Mail-Verifizierung
- Optional: Ablaufdatum für aktive Viewer-Freigaben und Gruppen/Organisationen

## Abgrenzung

Diese Iteration enthält bewusst keine öffentlichen „Jeder mit Link“-Freigaben, keine externen
Gäste ohne IMANTAS-Konto, keine Weitergaberechte für Bearbeiter und keine vollständige Organisation-
oder Teamverwaltung. Diese Funktionen würden die Berechtigungs- und Datenschutzgrenzen erheblich
erweitern und sollten erst nach den Cross-Tenant-Tests ergänzt werden.
