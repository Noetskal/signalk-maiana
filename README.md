# signalk-maiana

Signal K plugin for the MAIANA / MAIANA Blue AIS transponder on a MacArthur HAT. It covers the everyday functions of the OpenPlotter MAIANA app and does not need OpenPlotter.

- Checks the requirements and shows the steps for anything missing
- Shows hardware, station data, transmit state and radio interference
- Changes the station data (MMSI, name, call sign, dimensions)
- Switches transmission on and off, in the panel or via Signal K PUT
- Reports success only after the MAIANA has confirmed the change

## Requirements

The plugin panel checks these points and shows the steps for anything that is missing. It changes nothing on the system itself.

- Signal K server with Node.js 20 or newer
- MAIANA connected to the MacArthur HAT, with 12V SW connected
- The serial port enabled and its login console disabled: `sudo raspi-config` -> Interface Options -> Serial Port, login shell **No**, hardware **Yes**
- Raspberry Pi 5 only: `dtparam=uart0=on` in `/boot/firmware/config.txt`

Reboot the Pi after changing these settings.

The same check runs in a terminal, as the user that runs Signal K. It covers everything except whether the MAIANA answers:

    node ~/.signalk/node_modules/signalk-maiana/lib/requirements.js

## Installation

    cd ~/.signalk
    npm install --allow-git=all https://github.com/Noetskal/signalk-maiana.git

Run the same command to update. Restart Signal K afterwards. npm 12 and newer refuse to install from Git without `--allow-git=all`; older versions ignore the option.

## Setup

1. In Signal K, add a connection under Data -> Connections (older servers: Server -> Data Connections):
   - Type NMEA 0183, source Serial, 38400 baud, ID `maiana`
   - Serial port: `/dev/ttyAMA0` on a Pi 5, usually `/dev/serial0` on older models
   - "Send nmea0183 event for": keep **All sentences**, otherwise the plugin receives nothing
2. Restart Signal K and enable **MAIANA AIS** under Apps & Plugins -> Configuration (older servers: Server -> Plugin Config). Status, controls and settings are all in that panel. If **Requirements** lists open points, follow the steps shown there.
3. Enter the station data and save it. The MAIANA restarts, because it reads this data for transmission only at boot.

### Podman or Docker

Run the installation inside the container (replace `signalk-server` with its name from `podman ps`):

    podman exec -w /home/node/.signalk signalk-server npm install --allow-git=all https://github.com/Noetskal/signalk-maiana.git
    podman restart signalk-server

`/home/node/.signalk` must be a volume or a mounted folder, otherwise the plugin is lost when the container is recreated. The container also needs the serial port, for example `--device /dev/ttyAMA0`. For rootless Podman, the host user must be in the group `dialout` and the container needs `--group-add keep-groups`.

With the [Signal K Universal Installer](https://github.com/dirkwa/signalk-universal-installer), groups are already set up, but its hardware scan does not find the UART of the Raspberry Pi. Once `/dev/ttyAMA0` exists on the Pi, pass it to the container:

1. Open the container file: `nano ~/.config/containers/systemd/signalk-server.container`
2. Insert this line directly above `=== END USER ADDITIONS ===`: `AddDevice=-/dev/ttyAMA0`
3. Save the file and reboot the Pi. Data and plugins stay, and the installer keeps the line when it updates.

## Transmitting

The MAIANA transmits only if the software switch and the hardware switch allow it and station data is stored. On the MacArthur HAT, a closed hardware switch contact means **off**.

The plugin never enables transmission on its own. Saving station data keeps the switch as it was; a new device without station data stays off until you enable it.

### Switching via PUT

    curl -X PUT -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
      -d '{"value": false}' \
      http://localhost:3000/signalk/v1/api/vessels/self/sensors/ais/maiana/softwareTx

`$TOKEN` is a Signal K access token with write permission. The answer is `PENDING` at first, then `COMPLETED`: status 200 means that the MAIANA confirmed the state, any other status is an error.

## Signal K paths

All paths start with `sensors.ais.maiana.`

| Path | Content |
|---|---|
| `softwareTx` | Software switch, can be set via PUT |
| `hardwareSwitch` | Hardware switch allows transmission |
| `transmitting` | Transmission is active |
| `hardwarePresent`, `stationDataProvided` | Transmitter module present, station data stored |
| `connected` | The MAIANA is sending data |
| `station.*` | MMSI, name, call sign, type and dimensions |
| `hardwareRevision`, `firmwareRevision`, `serialNumber`, `mcu` | Device information |
| `noiseFloor.A`, `noiseFloor.B` | Noise floor per AIS channel |
| `lastTransmission.A`, `lastTransmission.B` | Type of the last message sent |

After 90 s without data, `connected` becomes `false` and the switch states become `null`.

Notifications under `notifications.sensors.ais.maiana.` report a lost connection, radio chip errors and radio interference.

## Radio interference

The MAIANA measures the noise floor of both AIS channels every 30 s. Values above 64 count as interference and raise a notification, which can be turned off in the plugin settings. The panel shows the last hour; this history is lost when Signal K restarts.

## Not included

Firmware update, erasing station data and factory reset.

## Legal

You may only transmit with a permitted device and an assigned MMSI. The MAIANA is not tested for regulatory compliance.

License: [MIT](LICENSE)
