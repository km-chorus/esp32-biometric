#include "WifiLink.h"
#include <WiFi.h>
#include "config.h"

static const char* statusName(wl_status_t s) {
  switch (s) {
    case WL_CONNECTED: return "connected";
    case WL_NO_SSID_AVAIL: return "network not found";
    case WL_CONNECT_FAILED: return "connection failed";
    case WL_CONNECTION_LOST: return "connection lost";
    case WL_DISCONNECTED: return "disconnected";
    case WL_IDLE_STATUS: return "idle";
    default: return "unknown";
  }
}

void WifiLink::begin(const char* ssid, const char* password, int channel) {
  ssid_ = ssid;
  password_ = password;
  channel_ = channel;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(false);   // reconnection is handled here, with logging and backoff
  nextAttemptAt_ = 0;
}

void WifiLink::startAttempt() {
  attempt_++;
  Serial.printf("[WIFI] Connecting to \"%s\" (attempt %lu)...\n", ssid_, (unsigned long)attempt_);
  WiFi.disconnect();
  WiFi.begin(ssid_, password_, channel_);
  attempting_ = true;
  attemptStartedAt_ = millis();
}

void WifiLink::loop() {
  uint32_t now = millis();

  // Test aid: hold the link down while a simulated outage is requested.
  if (outageRequested_) {
    if (!outageActive_) {
      outageActive_ = true;
      attempting_ = false;
      WiFi.disconnect();
      Serial.println("[WIFI] Simulated outage ON: Wi-Fi disconnected on purpose. Scans will be queued.");
    }
    if (connected_) {
      connected_ = false;
    }
    return;
  }
  if (outageActive_) {
    outageActive_ = false;
    Serial.println("[WIFI] Simulated outage OFF: reconnecting.");
    backoffMs_ = 2000;
    nextAttemptAt_ = 0;
  }

  wl_status_t status = WiFi.status();
  bool up = status == WL_CONNECTED;

  if (up && !connected_) {
    connected_ = true;
    attempting_ = false;
    attempt_ = 0;
    backoffMs_ = 2000;
    Serial.printf("[WIFI] Connected. IP %s, RSSI %ld dBm, gateway %s\n", WiFi.localIP().toString().c_str(),
                  (long)WiFi.RSSI(), WiFi.gatewayIP().toString().c_str());
    return;
  }
  if (!up && connected_) {
    connected_ = false;
    Serial.printf("[WIFI] Link lost (%s). Will reconnect.\n", statusName(status));
    nextAttemptAt_ = now;   // first retry immediately
  }
  if (up) return;

  if (attempting_) {
    if (now - attemptStartedAt_ < WIFI_ATTEMPT_TIMEOUT_MS) return;
    attempting_ = false;
    Serial.printf("[WIFI] Attempt timed out (%s). Next try in %lu s.\n", statusName(status),
                  (unsigned long)(backoffMs_ / 1000));
    nextAttemptAt_ = now + backoffMs_;
    backoffMs_ = min<uint32_t>(backoffMs_ * 2, WIFI_RETRY_MAX_MS);
    return;
  }
  if ((int32_t)(now - nextAttemptAt_) >= 0) startAttempt();
}

int32_t WifiLink::rssi() const { return connected_ ? WiFi.RSSI() : 0; }
String WifiLink::ip() const { return connected_ ? WiFi.localIP().toString() : String("-"); }
