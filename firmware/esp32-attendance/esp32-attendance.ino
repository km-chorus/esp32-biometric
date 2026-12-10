// ESP32 attendance terminal: SIMULATION BUILD (Wokwi).
//
// Push buttons stand in for a fingerprint sensor. Pressing button N reports
// "sensor template slot N matched": no fingerprint is read or matched.
// The backend maps (device, slot) to an enrolled student and decides
// everything else: session, eligibility, late/present, duplicates.
//
// Structure
//   loop()        core 1  reads the scan source and serial commands, queues events
//   networkTask   core 0  keeps Wi-Fi up, sends heartbeats, delivers queued events
// so a slow or failing HTTP request never blocks a scan.
//
// Serial commands (115200 baud): 1/2/3 simulate a button, n toggle Wi-Fi outage,
// r re-send the last delivered event (duplicate test), q queue, s status, h help.

#include <Arduino.h>
#include <Preferences.h>
#include <esp_random.h>
#include "config.h"
#include "secrets.h"
#include "ApiClient.h"
#include "ButtonScanSource.h"
#include "DeviceClock.h"
#include "EventQueue.h"
#include "WifiLink.h"

// ---- Scan source: replace these lines with a UartScanSource for a real sensor.
static const uint8_t FINGER_PINS[] = {PIN_BTN_FINGER_1, PIN_BTN_FINGER_2, PIN_BTN_FINGER_3};
static const uint16_t FINGER_SLOTS[] = {1, 2, 3};
static ButtonScanSource buttonSource(FINGER_PINS, FINGER_SLOTS, 3, DEBOUNCE_MS, SIMULATED_MATCH_SCORE);
static ScanSource& scanSource = buttonSource;

static DebouncedButton networkButton(PIN_BTN_NETWORK, DEBOUNCE_MS);
static EventQueue queue;
static WifiLink wifi;
static ApiClient api;
static uint32_t bootId = 0;

// Last event the server answered for, kept for the "r" duplicate test.
static SemaphoreHandle_t lastSentLock;
static QueuedEvent lastSent;
static bool hasLastSent = false;

// LED flashes requested by the network task, rendered by loop().
static volatile uint32_t okLedUntil = 0;
static volatile uint32_t errorLedUntil = 0;
static volatile bool authBlocked = false;

// ---------------------------------------------------------------------------

static void makeUuidV4(char out[37]) {
  uint8_t b[16];
  for (int i = 0; i < 16; i += 4) {
    uint32_t r = esp_random();   // hardware RNG (true random once Wi-Fi/RF is on)
    memcpy(b + i, &r, 4);
  }
  b[6] = (b[6] & 0x0F) | 0x40;   // version 4
  b[8] = (b[8] & 0x3F) | 0x80;   // RFC 4122 variant
  snprintf(out, 37, "%02x%02x%02x%02x-%02x%02x-%02x%02x-%02x%02x-%02x%02x%02x%02x%02x%02x",
           b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7], b[8], b[9], b[10], b[11], b[12], b[13], b[14], b[15]);
}

static uint32_t nextBootId() {
  Preferences prefs;
  prefs.begin("device", false);
  uint32_t id = prefs.getUInt("boot", 0) + 1;
  prefs.putUInt("boot", id);
  prefs.end();
  return id;
}

static String eventTimeIso(const QueuedEvent& e) {
  if (e.scannedAtMs > 0) return DeviceClock::iso8601(e.scannedAtMs);
  return String();
}

static void queueScan(const ScanResult& scan, const char* origin) {
  QueuedEvent e = {};
  makeUuidV4(e.eventId);
  e.templateId = scan.templateId;
  e.matchScore = scan.matchScore;
  e.capturedUptimeMs = DeviceClock::uptimeMs();
  e.scannedAtMs = DeviceClock::nowEpochMs();   // 0 if the clock is not synced yet
  e.bootId = bootId;

  Serial.println();
  Serial.printf("[SCAN] %s -> SIMULATED match, sensor template slot %u (no biometric matching performed)\n",
                origin, scan.templateId);
  Serial.printf("[SCAN] Event %s at %s\n", e.eventId,
                e.scannedAtMs ? DeviceClock::iso8601(e.scannedAtMs).c_str() : "(clock not synced: time filled in later)");

  if (!queue.push(e)) {
    Serial.printf("[QUEUE] FULL (%u events): this scan was NOT stored. Restore the connection to drain the queue.\n",
                  queue.capacity());
    errorLedUntil = millis() + 1500;
    return;
  }
  Serial.printf("[QUEUE] Queued (%u waiting)%s\n", queue.size(), wifi.connected() ? "" : " - offline, will send when reconnected");
}

// ---------------------------------------------------------------------------
// Network task

static void printResult(const QueuedEvent& e, const EventResponse& r) {
  if (r.httpStatus <= 0) {
    Serial.printf("[API] Event %.8s: no response (%s). Kept for retry.\n", e.eventId, r.transportError.c_str());
    return;
  }
  Serial.printf("[API] Event %.8s -> HTTP %d, outcome \"%s\" => %s\n", e.eventId, r.httpStatus,
                r.outcome.c_str(), deliveryName(r.delivery));
  if (r.studentName.length()) {
    Serial.printf("[API]   Student: %s (%s)%s%s\n", r.studentName.c_str(), r.admissionNumber.c_str(),
                  r.attendanceStatus.length() ? ", status " : "", r.attendanceStatus.c_str());
  }
  if (r.sessionTitle.length()) Serial.printf("[API]   Session: %s\n", r.sessionTitle.c_str());
  if (r.originalOutcome.length()) Serial.printf("[API]   Already processed earlier as \"%s\": nothing changed.\n", r.originalOutcome.c_str());
  if (r.message.length()) Serial.printf("[API]   %s\n", r.message.c_str());
}

static void networkTask(void*) {
  uint32_t heartbeatEveryMs = HEARTBEAT_DEFAULT_S * 1000UL;
  uint32_t nextHeartbeatAt = 0;
  uint32_t nextSendAt = 0;
  bool wasConnected = false;

  for (;;) {
    wifi.loop();
    DeviceClock::loop();
    uint32_t now = millis();

    if (wifi.connected() && !wasConnected) {
      nextHeartbeatAt = now;   // announce ourselves straight away
      nextSendAt = now;        // and flush anything queued while offline
      uint16_t waiting = queue.size();
      if (waiting) Serial.printf("[QUEUE] Back online: delivering %u queued event(s).\n", waiting);
    }
    wasConnected = wifi.connected();

    if (wifi.connected()) {
      if ((int32_t)(now - nextHeartbeatAt) >= 0) {
        HeartbeatResponse hb = api.heartbeat((uint32_t)(DeviceClock::uptimeMs() / 1000), wifi.rssi(), queue.size(), ESP.getFreeHeap());
        if (hb.ok) {
          DeviceClock::setFromServer(hb.serverEpochMs);
          if (hb.intervalSeconds) heartbeatEveryMs = hb.intervalSeconds * 1000UL;
          if (authBlocked) Serial.println("[HB] Credentials accepted again.");
          authBlocked = false;
          Serial.printf("[HB] OK. Server time %s, next in %lu s, %u queued\n",
                        DeviceClock::iso8601(hb.serverEpochMs).c_str(), (unsigned long)(heartbeatEveryMs / 1000), queue.size());
          nextHeartbeatAt = now + heartbeatEveryMs;
        } else {
          if (hb.httpStatus == 401 || hb.httpStatus == 403) authBlocked = true;
          Serial.printf("[HB] Failed (%s%s). Retrying in %d s.\n",
                        hb.httpStatus > 0 ? (String("HTTP ") + hb.httpStatus + " ").c_str() : "",
                        hb.error.c_str(), HEARTBEAT_RETRY_S);
          nextHeartbeatAt = now + HEARTBEAT_RETRY_S * 1000UL;
        }
      }

      QueuedEvent e;
      if ((int32_t)(now - nextSendAt) >= 0 && queue.peek(e)) {
        // Back-fill the timestamp of a scan captured before the clock synced.
        if (e.scannedAtMs == 0 && e.bootId == bootId && DeviceClock::isSynced()) {
          e.scannedAtMs = DeviceClock::epochAtUptime(e.capturedUptimeMs);
          queue.replaceFront(e);
        }
        if (e.attempts > 0) Serial.printf("[API] Retrying event %.8s (attempt %u, same event id)\n", e.eventId, e.attempts + 1);

        EventResponse r = api.sendEvent(e, eventTimeIso(e));
        printResult(e, r);

        switch (r.delivery) {
          case Delivery::Delivered:
          case Delivery::Rejected:
          case Delivery::Invalid: {
            queue.popFront();
            xSemaphoreTake(lastSentLock, portMAX_DELAY);
            lastSent = e;
            hasLastSent = r.delivery != Delivery::Invalid;
            xSemaphoreGive(lastSentLock);
            bool good = r.delivery == Delivery::Delivered &&
                        (r.outcome == "recorded" || r.outcome == "already_recorded" ||
                         (r.outcome == "duplicate_event" && (r.originalOutcome == "recorded" || r.originalOutcome == "already_recorded")));
            if (good) okLedUntil = millis() + 1200; else errorLedUntil = millis() + 1200;
            authBlocked = false;
            nextSendAt = now + 200;   // small gap between queued events
            break;
          }
          case Delivery::AuthFailed:
            authBlocked = true;
            errorLedUntil = millis() + 1500;
            Serial.printf("[API] Device credential refused. Check DEVICE_ID/DEVICE_TOKEN in secrets.h. Pausing %d s; event kept.\n",
                          AUTH_FAILURE_PAUSE_MS / 1000);
            nextSendAt = now + AUTH_FAILURE_PAUSE_MS;
            break;
          case Delivery::RetryLater: {
            e.attempts++;
            queue.replaceFront(e);
            uint32_t backoff = RETRY_BASE_MS << min<uint16_t>(e.attempts - 1, 5);
            backoff = min<uint32_t>(backoff, RETRY_MAX_MS) + (esp_random() % 500);   // jitter
            Serial.printf("[API] Will retry in %.1f s.\n", backoff / 1000.0);
            nextSendAt = now + backoff;
            break;
          }
        }
      }
    }
    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

// ---------------------------------------------------------------------------
// Serial commands

static void printQueueItem(const QueuedEvent& e, uint16_t index) {
  Serial.printf("  %2u. %s slot %u, attempts %u, %s\n", index + 1, e.eventId, e.templateId, e.attempts,
                e.scannedAtMs ? DeviceClock::iso8601(e.scannedAtMs).c_str() : "time pending");
}

static void printStatus() {
  Serial.println();
  Serial.printf("[STATUS] Device %s, firmware %s, scan source: %s\n", DEVICE_ID, FIRMWARE_VERSION, scanSource.describe());
  Serial.printf("[STATUS] Server %s\n", api.baseUrl());
  Serial.printf("[STATUS] Wi-Fi %s (IP %s, RSSI %ld)%s\n", wifi.connected() ? "connected" : "DOWN", wifi.ip().c_str(),
                (long)wifi.rssi(), wifi.simulatedOutage() ? " [simulated outage]" : "");
  Serial.printf("[STATUS] Clock %s%s%s, queue %u/%u, credentials %s\n", DeviceClock::sourceName(),
                DeviceClock::isSynced() ? " " : "", DeviceClock::isSynced() ? DeviceClock::iso8601(DeviceClock::nowEpochMs()).c_str() : "",
                queue.size(), queue.capacity(), authBlocked ? "REFUSED" : "ok");
}

static void printHelp() {
  Serial.println("Commands: 1/2/3 simulate button 1/2/3 | n toggle Wi-Fi outage | r re-send last event (duplicate test) | q show queue | s status | h help");
}

static void toggleOutage() {
  wifi.setSimulatedOutage(!wifi.simulatedOutage());
}

static void handleSerial() {
  while (Serial.available()) {
    char c = Serial.read();
    switch (c) {
      case '1': case '2': case '3': {
        ScanResult s = {FINGER_SLOTS[c - '1'], SIMULATED_MATCH_SCORE};
        char origin[32];
        snprintf(origin, sizeof(origin), "Serial command '%c'", c);
        queueScan(s, origin);
        break;
      }
      case 'n': case 'N': toggleOutage(); break;
      case 'r': case 'R': {
        QueuedEvent copy;
        bool have;
        xSemaphoreTake(lastSentLock, portMAX_DELAY);
        copy = lastSent;
        have = hasLastSent;
        xSemaphoreGive(lastSentLock);
        if (!have) {
          Serial.println("[TEST] Nothing delivered yet to re-send.");
          break;
        }
        copy.attempts = 0;
        Serial.printf("\n[TEST] Re-sending event %s with the SAME event id: the server must answer duplicate_event.\n", copy.eventId);
        if (!queue.push(copy)) Serial.println("[QUEUE] Full; test skipped.");
        break;
      }
      case 'q': case 'Q':
        Serial.printf("[QUEUE] %u event(s) waiting\n", queue.size());
        queue.forEach(printQueueItem);
        break;
      case 's': case 'S': printStatus(); break;
      case 'h': case 'H': case '?': printHelp(); break;
      default: break;   // ignore newlines and anything else
    }
  }
}

// ---------------------------------------------------------------------------

static void renderLeds() {
  uint32_t now = millis();
  digitalWrite(PIN_LED_OK, (int32_t)(okLedUntil - now) > 0);
  bool errorBlink = authBlocked && (now / 250) % 2;
  digitalWrite(PIN_LED_ERROR, (int32_t)(errorLedUntil - now) > 0 || errorBlink);
  digitalWrite(PIN_LED_PENDING, queue.size() > 0);
  digitalWrite(PIN_LED_WIFI, wifi.connected() ? HIGH : (now / 300) % 2);
}

void setup() {
  Serial.begin(115200);
  delay(200);
  Serial.println();
  Serial.println("==============================================================");
  Serial.printf(" Attendance terminal %s, firmware %s\n", DEVICE_ID, FIRMWARE_VERSION);
  Serial.println(" SIMULATION: push buttons stand in for fingerprint matches.");
  Serial.println(" Button 1 -> slot 1, Button 2 -> slot 2, Button 3 -> slot 3");
  Serial.println(" Button 4 (GPIO 14) toggles a simulated Wi-Fi outage.");
  Serial.println("==============================================================");

  for (uint8_t pin : {PIN_LED_OK, PIN_LED_ERROR, PIN_LED_PENDING, PIN_LED_WIFI}) {
    pinMode(pin, OUTPUT);
    digitalWrite(pin, LOW);
  }

  bootId = nextBootId();
  lastSentLock = xSemaphoreCreateMutex();
  queue.begin(EVENT_QUEUE_CAPACITY);
  if (queue.size()) Serial.printf("[QUEUE] %u undelivered event(s) restored from flash.\n", queue.size());

  scanSource.begin();
  networkButton.begin();
  DeviceClock::begin();
  wifi.begin(WIFI_SSID, WIFI_PASSWORD, WIFI_CHANNEL);
  api.begin(SERVER_BASE_URL, DEVICE_ID, DEVICE_TOKEN, FIRMWARE_VERSION);
  Serial.printf("[API] Backend: %s\n", SERVER_BASE_URL);
  printHelp();

  // Core 0 runs the Wi-Fi stack too; the Arduino loop stays on core 1.
  xTaskCreatePinnedToCore(networkTask, "network", 12288, nullptr, 1, nullptr, 0);
}

void loop() {
  ScanResult scan;
  if (scanSource.poll(scan)) {
    char origin[24];
    snprintf(origin, sizeof(origin), "Button %u pressed", buttonSource.lastButton());
    queueScan(scan, origin);
  }
  if (networkButton.pressed()) toggleOutage();
  handleSerial();
  renderLeds();
  delay(5);
}
