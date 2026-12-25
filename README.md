# signalk-maiana

Signal K plugin for the MAIANA / MAIANA Blue AIS transponder. Replaces the OpenPlotter MAIANA app.

## Voraussetzungen
1. MAIANA am MacArthur HAT (UART0), 12V SW angeschlossen.
2. UART0 im Betriebssystem aktiviert, serielle Konsole darauf abgeschaltet (`sudo raspi-config` -> Interface Options -> Serial Port: Login-Shell **Nein**, Hardware **Ja**). Auf dem Pi 5 zusätzlich `dtparam=uart0=on` in `/boot/firmware/config.txt`; das Gerät ist dann `/dev/ttyAMA0`.
3. In Signal K eine Datenverbindung: NMEA 0183, seriell, 38400 Baud, ID `maiana`.

## Installation
    cd ~/.signalk
    npm install https://github.com/Noetskal/signalk-maiana.git
Signal K neu starten, unter Server → Plugin Config das Plugin **MAIANA AIS** aktivieren. Status, Schalter und Schiffsdaten stehen direkt dort.

Läuft Signal K im Container, muss `/dev/ttyAMA0` in den Container durchgereicht werden.

## Sende-Schalter per PUT
    curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      -d '{"value": false}' \
      http://localhost:3000/signalk/v1/api/vessels/self/sensors/ais/maiana/softwareTx
Die Antwort ist zunächst `PENDING`; `COMPLETED` mit 200 erst, wenn die MAIANA den Zustand bestätigt hat.
Gesendet wird nur, wenn Software-Schalter, Hardware-Schalter und Schiffsdaten passen (`sensors.ais.maiana.transmitting`).

## Verhalten
- Das Plugin schaltet das Senden nie selbst ein.
- Nach dem Speichern wird die MAIANA neu gestartet (die Firmware liest die Daten zum Senden nur beim Start) und zurückgelesen.
- Ein neues Gerät ohne Schiffsdaten bleibt nach dem ersten Speichern stumm, bis du das Senden einschaltest.
- Kommen 90 s keine Meldungen, werden Schalterzustände als unbekannt (`null`) angezeigt.

## Nicht enthalten
Firmware-Update, Löschen der Schiffsdaten, Werksreset.

## Hinweis
Senden darf nur, wer ein zulässiges Gerät und eine zugeteilte MMSI hat. MAIANA ist nicht auf Konformität geprüft.
