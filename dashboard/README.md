# PULSE — smartwatch dashboard

A responsive, local-first dashboard for the **Seeed Studio XIAO nRF52840**, **LSM6DSOX**, **MAX30102**, and **3.7 V / 500 mAh lithium-ion battery**. Built with browser-native HTML, CSS, SVG, and JavaScript. No install, build step, account, or backend is required.

## Run

With Node.js 20 or newer, run from this folder:

```sh
node server.mjs
```

Open **http://localhost:3000**. If npm is available, `npm start` and `npm run dev` do the same thing. Set the `PORT` environment variable to choose another port. The server binds to the local computer only.

Run the automated checks with:

```sh
node --test tests/*.test.mjs
```

## Interface

- **Overview:** heart rate, timeline and statistics; a customizable daily step goal; hourly movement; a watch preview.
- **Today / 7 days:** daily readings or weekly totals and daily heart-rate averages.
- **Activity:** the latest 100 rows, with CSV export of the full retained history.
- **My device:** connection, reported battery level, and hardware details.
- **Settings:** daily step target and firmware service / characteristic UUIDs.
- **Demo mode:** clearly marked, deterministic example data, separate from received watch data. The demo includes a full example day; timestamps can be later than the current time. No simulated readings are saved into watch history.

## Connect the watch

Use **Google Chrome or Microsoft Edge** with Bluetooth enabled. Web Bluetooth requires **localhost or HTTPS** and an explicit user click. The embedded preview may not expose Bluetooth; open the same local URL in Chrome or Edge if necessary. Click **Connect watch → Find my watch**, then choose the peripheral in the browser's native Bluetooth chooser. Pairing only succeeds if a supported data characteristic can be read or subscribed to.

The dashboard implements the receiver. The repository did not contain wearable firmware when this dashboard was added; the firmware must expose the following contract (or compatible standard services). The frontend does not calculate heart rate from raw optical samples or steps from raw IMU samples: those algorithms run on the nRF52840.

### Recommended: Nordic UART telemetry

| Purpose | UUID |
| --- | --- |
| Nordic UART service | `6e400001-b5a3-f393-e0a9-e50e24dcca9e` |
| TX / notify characteristic | `6e400003-b5a3-f393-e0a9-e50e24dcca9e` |

Both UUIDs can be changed in Settings to match your firmware. Advertise the service, then send UTF-8, newline-delimited JSON through its **notify** characteristic:

```json
{"hr":72,"steps":6842,"battery":82}
```

Append an actual newline (`\n`) after each object. Frames split across BLE packets are reassembled. Complete JSON objects without a newline are also accepted. Partial fields are supported, for example `{"hr":73}`. Use compact JSON or split larger frames across notifications to respect the negotiated BLE MTU; do not assume every frame fits in a legacy 20-byte notification.

| Field | Format | Meaning |
| --- | --- | --- |
| `hr` | Integer 1–300, or `null` | Heart rate in bpm; `null` means no usable sensor contact / signal. |
| `steps` | Nonnegative integer | Cumulative **daily** step count. Firmware should reset the counter at the start of the wearer's local day. |
| `battery` | Integer 0–100 | Battery percentage measured or estimated by firmware. Omit when unavailable. |

Example firmware notification payload, before MTU-aware chunking:

```cpp
// After processing MAX30102 and LSM6DSOX measurements:
char frame[80];
snprintf(frame, sizeof(frame), "{\"hr\":%u,\"steps\":%lu,\"battery\":%u}\n",
         bpm, (unsigned long)dailySteps, batteryPercent);
// Send `frame` on the configured TX/notify characteristic using
// the BLE library and notification size appropriate to your firmware.
```

### Standard services also supported

- Heart Rate service `0x180D`, measurement `0x2A37`: 8-bit and 16-bit heart-rate notifications, including supported sensor-contact flags.
- Battery service `0x180F`, Battery Level `0x2A19`: readable percentage and notifications where available.

The custom telemetry characteristic supplies steps. A watch exposing only the standard Heart Rate service will show heart rate; steps and battery remain empty until supplied. Unknown metrics are never replaced with estimates.

## Data behavior

- All received samples are timestamped with the receiving computer's local clock. The watch does not need to send timestamps for this initial protocol.
- The latest values update with each notification. A browser snapshot is saved at most every 15 seconds, plus the latest snapshot on disconnect or page hide. Up to 4,000 snapshots from the past seven days are retained in `localStorage`.
- Hourly steps use **differences between cumulative counts**, beginning with the first received baseline. Steps taken before connection remain in the daily total but cannot be assigned to an hour. Negative differences from counter resets are ignored.
- Weekly steps use the highest received daily cumulative total. Only days with received data are populated. Missing days are not treated as measured zeroes.
- Disconnecting preserves the most recent readings and marks them disconnected. Reloading restores saved watch readings with a disconnected label when history is available; otherwise it opens the demo. **My device → Explore demo mode** explicitly switches to simulated data.
- CSV exports distinguish `demo` and `watch` samples. Settings and watch history remain on this browser; there is no data upload, analytics, or cloud service. Google Fonts is requested for typography, with system-font fallbacks.

The prototype displays measurements and goals without making clinical assessments. Actual sensor accuracy, battery estimation, step detection, and transmission cadence depend on the firmware and physical sensor placement.

Reference: [Chrome's official Web Bluetooth guide](https://developer.chrome.com/docs/capabilities/bluetooth).
