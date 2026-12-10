// Build-time configuration for the ESP32 attendance terminal (simulation build).
// Device credentials live in secrets.h, never here.
#pragma once

#define FIRMWARE_VERSION "0.1.0-sim"

// ---- Network -------------------------------------------------------------
// Wokwi's simulated access point: open, no password. Fixing the channel
// skips the Wi-Fi scan and saves about 4 seconds per connection.
#define WIFI_SSID     "Wokwi-GUEST"
#define WIFI_PASSWORD ""
#define WIFI_CHANNEL  6

// Where the Express backend is reachable FROM THE SIMULATED ESP32.
// - Wokwi for VS Code / Private IoT Gateway: host.wokwi.internal is the
//   computer running the simulator, so this reaches `npm run dev` on port 3000.
// - wokwi.com without the Private Gateway: the simulator cannot see your
//   computer; use a tunnel URL instead, e.g. "https://<name>.trycloudflare.com".
#define SERVER_BASE_URL "http://host.wokwi.internal:3000"

// ---- Pins (ESP32 DevKit V1) ------------------------------------------------
// Buttons connect the GPIO to GND and use the internal pull-up: pressed = LOW.
// GPIO 32/33/27/14 have internal pull-ups and are not boot-strapping pins.
#define PIN_BTN_FINGER_1 32   // simulated fingerprint, sensor template slot 1
#define PIN_BTN_FINGER_2 33   // slot 2
#define PIN_BTN_FINGER_3 27   // slot 3
#define PIN_BTN_NETWORK  14   // test aid: toggles a simulated Wi-Fi outage

#define PIN_LED_OK      25    // green: attendance recorded / accepted
#define PIN_LED_ERROR   26    // red: rejected, or a failure
#define PIN_LED_PENDING  4    // yellow: events waiting in the offline queue
#define PIN_LED_WIFI     2    // blue (on-board LED): on = connected, blinking = connecting

// ---- Behaviour -------------------------------------------------------------
#define DEBOUNCE_MS             30
#define SIMULATED_MATCH_SCORE   150     // fixed value; a real sensor reports its own score
#define HTTP_TIMEOUT_MS         5000
#define HEARTBEAT_DEFAULT_S     30      // replaced by the server's heartbeatIntervalSeconds
#define HEARTBEAT_RETRY_S       10
#define RETRY_BASE_MS           2000    // event retry backoff: 2 s, 4 s, 8 s … capped
#define RETRY_MAX_MS            60000
#define AUTH_FAILURE_PAUSE_MS   60000   // after 401/403, wait before trying again
#define EVENT_QUEUE_CAPACITY    32      // events kept (in flash) while the server is unreachable
#define WIFI_ATTEMPT_TIMEOUT_MS 10000
#define WIFI_RETRY_MAX_MS       30000
#define NTP_SERVER_1            "pool.ntp.org"
#define NTP_SERVER_2            "time.google.com"
