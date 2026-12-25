# signalk-maiana

Signal K plugin for the MAIANA / MAIANA Blue AIS transponder. Replaces the OpenPlotter MAIANA app.

## Requirements
1. MAIANA connected to the MacArthur HAT (UART0), 12V SW connected.
2. UART0 enabled and the serial login console disabled (`sudo raspi-config` -> Interface Options -> Serial Port: login shell **No**, hardware **Yes**). On a Pi 5 also add `dtparam=uart0=on` to `/boot/firmware/config.txt`; the device is then `/dev/ttyAMA0`.
3. A Signal K data connection: NMEA 0183, serial, 38400 baud, ID `maiana`.

## Installation
    cd ~/.signalk
    npm install https://github.com/Noetskal/signalk-maiana.git
Restart Signal K and enable **MAIANA AIS** under Server -> Plugin Config. Everything is shown there.

If Signal K runs in a container, pass `/dev/ttyAMA0` through to it.

## TX switch via PUT
    curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      -d '{"value": false}' \
      http://localhost:3000/signalk/v1/api/vessels/self/sensors/ais/maiana/softwareTx
The answer is `PENDING` at first; `COMPLETED` with 200 only after the MAIANA has confirmed the state.
It only transmits if the software switch, the hardware switch and the station data all allow it (`sensors.ais.maiana.transmitting`).

## Behaviour
- The plugin never enables transmission by itself.
- After saving, the MAIANA is restarted (the firmware reads the data for transmission only at boot) and read back.
- A new device without station data stays silent after the first save until you enable TX.
- After 90 s without data the switch states are shown as unknown (`null`).

## Radio interference
The MAIANA reports the noise floor of both AIS channels every 30 s. Values above 64 raise a notification.
The panel shows current, average and maximum of the last hour and a history chart. Radio chip errors are listed too.

## Not included
Firmware update, erasing station data, factory reset.

## Note
You may only transmit with a permitted device and an assigned MMSI. MAIANA is not tested for regulatory compliance.
