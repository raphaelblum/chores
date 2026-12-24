# Chores

Lokale Home-Assistant-App für zwei Personen: eine Aufgabenliste für den
Haushalt. Wiederkehrende Wartung (jährlich die Hebeanlage putzen, alle paar
Monate die Waschmaschine entfusseln), wöchentliche Aufgaben und einmalige
To-dos, jeweils zugewiesen, mit einer Erinnerung aufs Handy, wenn etwas fällig
wird.

Was die App fachlich tut, steht in [SPEC.md](./SPEC.md), die Begriffe in
[GLOSSARY.md](./GLOSSARY.md), der Weg dorthin unter `.scratch/chores-v1/`.

## Aufbau

Dieses Repository ist ein **App-Repository**: `repository.yaml` an der Wurzel
meldet es bei Home Assistant an, die App selbst liegt in `chores/`. Home
Assistant baut jede App mit ihrem eigenen Ordner als Docker-Kontext, alles fürs
Image muss also darin liegen.

| Ort | Inhalt |
|---|---|
| `repository.yaml` | Meldet das Repository bei Home Assistant an |
| `chores/shared/` | Typen der API und die Terminlogik, von Server und Frontend gemeinsam benutzt |
| `chores/server/` | Node-Server ohne Abhängigkeiten: liefert API und gebautes Frontend, SQLite über `node:sqlite` |
| `chores/server/schema.sql` | Das komplette Datenbankschema |
| `chores/web/` | Frontend mit React und Vite |
| `chores/dev/mock-ha.ts` | Ein kleines falsches Home Assistant für die Entwicklung |
| `chores/config.yaml`, `chores/Dockerfile` | Verpackung als Home-Assistant-App |

Die Datenbank liegt produktiv in `/data/chores.db`. Nur dieser Pfad übersteht
App-Updates und landet in den Home-Assistant-Backups. Für ein Backup hält Home
Assistant die App ein paar Sekunden an (`backup: cold`), damit die Datei nie
halb geschrieben gesichert wird.

## Entwickeln

Vorausgesetzt ist Node 22.18 oder neuer; produktiv läuft Node 24.

```bash
cd chores
npm install
npm run dev
```

Das startet die API auf Port 8099 und Vite auf 5173, das `/api` dorthin
weiterreicht. Die Entwicklungs-Datenbank liegt in `chores/data/dev.db` und ist
ignoriert, sie darf jederzeit gelöscht werden (`CHORES_DB` legt sie woanders
hin).

Einzeln geht auch `npm run dev:server` und `npm run dev:web`. `npm run
typecheck` prüft Server und Frontend zusammen, `npm test` fährt alle Tests.

### Erinnerungen ohne Home Assistant ausprobieren

Lokal fehlt der Supervisor, also auch die Handys. Dafür gibt es ein falsches
Home Assistant, das zwei Handys kennt und jede Benachrichtigung ausgibt:

```bash
npm run dev:ha                                   # lauscht auf Port 8123
HA_API_URL=http://localhost:8123/api HA_TOKEN=dev npm run dev:server
```

Mit `HA_API_URL` (`http://<ha>:8123/api`) und `HA_TOKEN` (ein Long-Lived Access
Token) spricht der Dev-Server stattdessen mit einer echten Instanz.

## In Home Assistant installieren

Alles im Browser, ohne Dateizugriff auf den Pi. Vorausgesetzt ist HAOS in der
64-Bit-Variante.

1. *Einstellungen → Apps*, dann **App installieren**, im ⋮-Menü
   **Repositories**, und dort die URL dieses Repositories eintragen.
2. Die Liste neu laden. **Chores** steht jetzt als eigener Abschnitt in der
   Liste.
3. Installieren. Der erste Build dauert auf einem Raspberry Pi einige Minuten,
   weil das Image dort entsteht.
4. Starten. Die App erscheint als Eintrag „Chores“ in der Seitenleiste.
5. In der App unter *Einstellungen* für beide Personen das Handy verknüpfen
   und mit „Test senden“ prüfen.

Home Assistant klont das Repository selbst, es muss also vom Pi aus erreichbar
und deshalb öffentlich sein.

Ein eigener Login fehlt bewusst: die App ist nur über Ingress erreichbar und
erbt damit die Anmeldung von Home Assistant. Es ist kein Port nach außen
geöffnet, und der Server antwortet nur dem Ingress-Proxy.

Nach einer neuen Version: `version` in `chores/config.yaml` erhöhen und pushen.
Home Assistant bietet die Aktualisierung dann von selbst an, `/data` bleibt
erhalten.
