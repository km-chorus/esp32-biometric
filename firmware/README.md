# ESP32 attendance terminal: Wokwi simulation

`esp32-attendance/` is the firmware for the ESP32 DevKit V1 (ESP32-WROOM-32) attendance terminal,
in its **simulation build**. Push buttons stand in for fingerprint matches: pressing button *N*
reports "sensor template slot *N* matched". **No fingerprint is read and no biometric matching
happens**; the simulator only reproduces the communication workflow between device and backend.

The ESP32 talks only to the backend's device API over HTTP. It never connects to the database.

## Circuit (`diagram.json`)

| Part | ESP32 pin | Purpose |
|---|---|---|
| Button 1 (key `1`) | GPIO 32 → button → GND | Simulated fingerprint, slot 1 |
| Button 2 (key `2`) | GPIO 33 → button → GND | Simulated fingerprint, slot 2 |
| Button 3 (key `3`) | GPIO 27 → button → GND | Simulated fingerprint, slot 3 |
| Button 4 (key `n`) | GPIO 14 → button → GND | Test aid: toggle a simulated Wi-Fi outage |
| Green LED + 220 Ω | GPIO 25 | Attendance recorded / accepted |
| Red LED + 220 Ω | GPIO 26 | Rejected or failed; blinks while the credential is refused |
| Yellow LED + 220 Ω | GPIO 4 | Events waiting in the offline queue |
| On-board blue LED | GPIO 2 | Wi-Fi: on = connected, blinking = connecting |
| Serial monitor | TX0/RX0 | 115200 baud log and commands |

Buttons use the internal pull-ups (pressed = LOW). GPIO 32/33/27/14 have pull-ups and are not
boot-strapping pins. Wokwi simulates contact bounce, which the firmware debounces (30 ms).

## How the simulated ESP32 reaches the backend

The simulated ESP32 is **not** on your computer's network, so `localhost` on the device is the
device itself. Wokwi gives it Wi-Fi through a gateway:

| Where the simulation runs | Can it reach `npm run dev` on this PC? | `SERVER_BASE_URL` |
|---|---|---|
| **Wokwi for VS Code** (used here) | Yes: the extension bundles the Private IoT Gateway | `http://host.wokwi.internal:3000` |
| wokwi.com, paid plan | Yes: run the `wokwigw` gateway, then F1 → "Enable Private Wokwi IoT Gateway" | `http://host.wokwi.internal:3000` |
| wokwi.com, free plan | No: the public gateway reaches the internet only | A tunnel URL, e.g. `https://<name>.trycloudflare.com` |

`host.wokwi.internal` is the name the Private Gateway gives the computer running the simulator.
The device joins the open access point `Wokwi-GUEST` on channel 6. A tunnel exposes the dev server
publicly while it runs; HTTPS through a tunnel uses `setInsecure()`, which is for development only.

## Build and run (Wokwi for VS Code)

1. Backend: `npm run dev` (port 3000).
2. Register the device and write its credential into the firmware (once; rerun with `--rotate` for a new token):
   ```
   npm run device:register -- --uid WOKWI-ESP32-01 --name "Wokwi simulator" --simulated --secrets firmware/esp32-attendance/secrets.h
   ```
3. Demo data: students enrolled in slots 1–3 and an open session with them on the roster:
   ```
   npm run seed:device-demo -- --device WOKWI-ESP32-01
   ```
4. Compile (arduino-cli with the `esp32:esp32` core and the ArduinoJson library):
   ```
   cd firmware/esp32-attendance
   arduino-cli compile --fqbn esp32:esp32:esp32 --output-dir build .
   ```
5. In VS Code open `firmware/esp32-attendance/diagram.json` and run **Wokwi: Start Simulator**
   (F1). The first run asks you to activate a free Wokwi licence in the browser.
6. Press the buttons (or keys 1/2/3 with the simulator focused) and watch the Serial Monitor and the
   dashboard at http://localhost:3000.

On wokwi.com instead: create an ESP32 project, then copy in every `.ino`, `.h` and `.cpp` file,
`diagram.json` and `libraries.txt`.

## Serial commands

`1` `2` `3` simulate the buttons · `n` toggle the Wi-Fi outage · `r` re-send the last delivered event
with the same event id (duplicate test) · `q` list the queue · `s` status · `h` help.

## Reliability

| Implemented | How |
|---|---|
| A retry never creates a duplicate | Each scan gets a UUID v4 at capture time; retries reuse it, and the server keys events on (device, event id). A repeat returns `duplicate_event` with the original outcome. |
| A second scan by the same student is harmless | One attendance record per (session, student); the server answers `already_recorded`. |
| An outage does not lose scans | Scans are queued in flash (NVS, 32 events) and delivered in order once Wi-Fi and the server are back, even after a reboot. |
| The original scan time is kept | `scannedAt` is the capture time. Scans taken before the clock synced are back-dated from uptime once it syncs, in the same boot. |
| Responses are interpreted | 201/200 delivered → removed; 422 final rejection (stored by the server) → removed; 400 malformed → removed; 401/403 → kept, pause 60 s; timeout/429/5xx → kept, exponential backoff 2 s…60 s with jitter. |
| Scanning never waits for the network | Scans are read on core 1; Wi-Fi, heartbeats and delivery run in a separate FreeRTOS task. |
| Wi-Fi recovers | Status changes are logged; reconnection uses a backoff of 2, 4, 8 … 30 s. |
| Clock | NTP when reachable, otherwise the server time from each heartbeat. |

Deferred:
- Signed or encrypted payloads, and TLS certificate pinning.
- Over-the-air updates and remote configuration (`GET /device/config`).
- If the queue is full (32 events), new scans are refused and the refusal is logged; nothing older is dropped.
- A scan taken before the clock ever synced, followed by a reboot, is sent without a time; the server then uses its receive time.

## Replacing the buttons with a real fingerprint sensor

Everything reads scans through the `ScanSource` interface (`ScanSource.h`). To use an R307/AS608
sensor on UART2:

1. Write `UartScanSource : ScanSource` using the Adafruit Fingerprint library over `Serial2`
   (e.g. RX 16, TX 17). Its `poll()` calls `getImage()` → `image2Tz()` → `fingerFastSearch()`, and on
   a match returns `{ finger.fingerID, finger.confidence }`. The sensor does the matching; only the
   slot number and score leave the device.
2. In `esp32-attendance.ino`, replace the `buttonSource` lines with the UART source.
3. Enrollment (storing templates in sensor slots) is a separate, admin-driven workflow and is not
   part of this milestone. The backend already maps (device, slot) to a student in
   `fingerprint_enrollments`.
4. Register the real device with its own id and token, without `--simulated`. Its records are then
   stored with source `device` rather than `simulation`.
