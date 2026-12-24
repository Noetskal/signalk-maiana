# Signal K MAIANA Plugin

Native Signal K server plugin for monitoring and configuring a MAIANA AIS transponder.

## Features in this development version

- UDP command interface (default `127.0.0.1:40440`)
- TCP status stream (default `127.0.0.1:10110`) with reconnect
- Query commands: `station?\r\n`, `tx?\r\n`, `sys?\r\n`
- Status parsing: `$PAISYS`, `$PAISTN`, `$PAITXCFG`
- Embedded React configuration panel in Signal K Admin
- Read-only discovery of physically available serial ports via the Signal K Server API
- Device status, hardware/firmware identity and TX status
- Validated station-data command and explicit software-TX control

Protocol details are based on the upstream OpenPlotter MAIANA integration. This is an early development build and still needs verification against the actual transponder.

## Embedded configuration panel

The plugin declares the `signalk-plugin-configurator` keyword and exposes `./PluginConfigurationPanel` through Webpack Module Federation. The panel is built to `public/remoteEntry.js` and is loaded by Signal K Admin in Server → Plugin Config.

The panel uses the Admin UI's React 19 runtime as a singleton. It calls the plugin's authenticated router endpoints under `/plugins/signalk-maiana`; it does not connect to the MAIANA device directly.

## Install for development

On the Signal K host:

```sh
cd ~/.signalk
npm install https://github.com/Noetskal/signalk-maiana.git
```

Restart Signal K, then enable **MAIANA AIS Transponder** under Server → Plugin Config.

## Configuration defaults

| Setting | Default |
| --- | --- |
| Enabled | true |
| MAIANA host | 127.0.0.1 |
| Command UDP port | 40440 |
| Status TCP port | 10110 |
| Poll interval | 30 seconds |
| TCP timeout | 2000 ms |

The TCP stream retries after disconnects. UDP is connectionless: a successful send is not proof of device receipt.

## Plugin router endpoints

The plugin registers admin-protected endpoints:

- `GET /status`
- `POST /refresh`
- `POST /station`
- `POST /transmission` with JSON `{"state":"on"}` or `{"state":"off"}`

The plugin also registers a native Signal K PUT handler for `vessels.self.MAIANA.transmission.softwareSwitch`:

- `PUT /signalk/v1/api/vessels/self/MAIANA/transmission/softwareSwitch` with `{"value":true}` sends `tx on`.
- The same path with `{"value":false}` sends `tx off`.
- Only JSON booleans are accepted. Signal K reports the action as pending until the UDP send completes. A completed request confirms that the command was handed to the local UDP stack, not that the transponder has changed state; verify the reported value from `$PAITXCFG`.

The Signal K plugin router mounts these under `/plugins/signalk-maiana`.

## Signal K data

Device values are published below `vessels.self` with source label `MAIANA`, including `MAIANA.hardwareRevision`, `MAIANA.station.MMSI`, and `MAIANA.transmission.softwareSwitch`.

## Development

```sh
npm install
npm test
npm run lint
npm run build
```

## Safety and known limitations

- TX is never enabled automatically; changing it requires an explicit confirmation in the Admin panel.
- Station data is validated before sending.
- Commands are not acknowledgements; refresh and inspect the device response.
- The plugin currently does not edit Signal K serial connection settings or restart Signal K.
- The serial-device inventory lists hardware ports only. Signal K's public plugin API does not expose the active `pipedProviders` configuration, baud rates or `toStdout` options; therefore automatic matching of a 38400-baud `maianaCommand` pipeline is not implemented. The plugin does not inspect private server internals or read `settings.json` directly.
- Channel noise-floor/last-message diagnostics and firmware flashing are not implemented yet.
- The current parser covers the three PAIS status sentences observed in the upstream integration. The OpenPlotter app also reads additional values from Signal K's `vessels.self.MAIANA` tree; those require a separate mapping implementation.
