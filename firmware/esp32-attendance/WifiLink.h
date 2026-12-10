// Wi-Fi station connection with status reporting and automatic reconnection
// (backoff 2 s, 4 s, 8 s … capped at WIFI_RETRY_MAX_MS).
//
// setSimulatedOutage(true) drops the link and keeps it down, so the offline
// queue and retry logic can be tested without editing the circuit.
#pragma once
#include <Arduino.h>

class WifiLink {
 public:
  void begin(const char* ssid, const char* password, int channel);
  void loop();                       // call often from the network task
  bool connected() const { return connected_; }
  void setSimulatedOutage(bool on) { outageRequested_ = on; }
  bool simulatedOutage() const { return outageRequested_; }
  int32_t rssi() const;
  String ip() const;

 private:
  void startAttempt();
  const char* ssid_ = "";
  const char* password_ = "";
  int channel_ = 0;
  bool connected_ = false;
  volatile bool outageRequested_ = false;
  bool outageActive_ = false;
  bool attempting_ = false;
  uint32_t attemptStartedAt_ = 0;
  uint32_t nextAttemptAt_ = 0;
  uint32_t backoffMs_ = 2000;
  uint32_t attempt_ = 0;
};
