#include "DeviceClock.h"
#include <esp_timer.h>
#include <sys/time.h>
#include <time.h>
#include "config.h"

namespace DeviceClock {

static volatile int64_t offsetMs = 0;   // epoch ms = uptime ms + offset
static volatile Source current = Source::None;

// Any time after 2023-11-14 means SNTP has set the system clock.
static const time_t PLAUSIBLE_EPOCH = 1700000000;

void begin() {
  configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);   // UTC; the server handles time zones
}

int64_t uptimeMs() { return esp_timer_get_time() / 1000; }

void loop() {
  if (current == Source::Ntp) return;
  struct timeval tv;
  gettimeofday(&tv, nullptr);
  if (tv.tv_sec > PLAUSIBLE_EPOCH) {
    int64_t epoch = (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000;
    offsetMs = epoch - uptimeMs();
    current = Source::Ntp;
    Serial.printf("[TIME] Clock synced by NTP: %s\n", iso8601(epoch).c_str());
  }
}

void setFromServer(int64_t epochMs) {
  if (current == Source::Ntp || epochMs <= 0) return;
  bool first = current == Source::None;
  offsetMs = epochMs - uptimeMs();
  current = Source::Server;
  if (first) Serial.printf("[TIME] Clock set from server heartbeat: %s\n", iso8601(epochMs).c_str());
}

bool isSynced() { return current != Source::None; }
Source source() { return current; }

const char* sourceName() {
  switch (current) {
    case Source::Ntp: return "NTP";
    case Source::Server: return "server";
    default: return "not synced";
  }
}

int64_t nowEpochMs() { return isSynced() ? uptimeMs() + offsetMs : 0; }
int64_t epochAtUptime(int64_t uptime) { return isSynced() ? uptime + offsetMs : 0; }

String iso8601(int64_t epochMs) {
  time_t seconds = (time_t)(epochMs / 1000);
  struct tm utc;
  gmtime_r(&seconds, &utc);
  char buf[32];
  size_t n = strftime(buf, sizeof(buf), "%Y-%m-%dT%H:%M:%S", &utc);
  snprintf(buf + n, sizeof(buf) - n, ".%03dZ", (int)(epochMs % 1000));
  return String(buf);
}

}  // namespace DeviceClock
