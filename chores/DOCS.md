# Chores

Die Aufgabenliste für den Haushalt zu zweit: wiederkehrende Wartung,
wöchentliche Aufgaben und einmalige To-dos. Ziel ist, nichts zu vergessen.

- **Wer bist du?** Beim ersten Öffnen fragt die App nach den beiden Namen, und
  danach auf jedem Gerät, wer es benutzt. Die Auswahl merkt sich die App pro
  Gerät; über den Kreis oben rechts lässt sie sich jederzeit wechseln. Einen
  Login gibt es nicht.
- **Aufgaben** sind wiederkehrend (täglich bis jährlich) oder einmalig, gehören
  einer Person oder „Egal wer“, und sind gemeinsam oder nur für eine Person.
  Die persönlichen Aufgaben der anderen Person sind ausgeblendet, lassen sich
  aber einblenden.
- **Wiederkehrend, zwei Arten:** „Ab Erledigung“ zählt das Intervall ab dem
  Tag, an dem die Aufgabe gemacht wurde (gut für Wartung). „Fester Termin“
  bleibt auf festen Tagen, etwa jeden Montag.
- **Erledigen, verschieben, überspringen:** Der Haken erledigt eine Aufgabe,
  „Morgen“ setzt eine fällige auf morgen.
  Ein Tipp auf die Aufgabe zeigt Notiz und Verlauf und bietet Verschieben,
  Überspringen, „Erledigt am …“ für einen früheren Tag, Bearbeiten und Löschen.
- **Erinnerungen:** Ab morgens (Uhrzeit in den Einstellungen wählbar, sonst
  08:00) steht auf dem Sperrbildschirm jeder Person eine Karte mit allem, was
  für sie fällig ist. Antippen und „Alle löschen“ entfernen sie nicht, nur
  gezieltes Wegwischen. Sie folgt dem, was erledigt wird, und verschwindet, wenn
  nichts mehr offen ist. Solange etwas offen ist, kommt sie alle 3 Stunden
  wieder, aber nicht nach 21 Uhr. Kommt tagsüber etwas für heute dazu, meldet
  sie sich ein paar Minuten später neu. Dafür in den Einstellungen pro Person
  das Handy auswählen, auf dem die Home-Assistant-App installiert ist, und mit
  „Test senden“ prüfen.
- **Voraussetzung für die Karte** (eine Live-Aktivität): iPhone mit iOS 17.2 oder
  neuer, die aktuelle Home-Assistant-App und Home Assistant 2026.7 oder neuer.
  In den iOS-Einstellungen müssen für Home Assistant Mitteilungen und
  Live-Aktivitäten erlaubt sein, und das iPhone muss Home Assistant erreichen,
  unterwegs also über einen Fernzugriff. Mit älteren Versionen kommt
  stattdessen eine gewöhnliche Benachrichtigung.
- **Daten:** liegen im App-Datenordner (`/data`) und sind damit Teil der
  Home-Assistant-Backups. Während eines Backups hält die App kurz an.
