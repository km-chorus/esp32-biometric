// Wall-clock time for scan timestamps.
//
// Sources, best first: NTP (once Wi-Fi is up), then the server time returned
// by each heartbeat. Until either is available the clock is "unsynced" and
// scans are stamped with their uptime only; the timestamp is filled in once
// the clock syncs, provided the device has not rebooted in between.
#pragma once
#include <Arduino.h>

namespace DeviceClock {

enum class Source : uint8_t { None, Server, Ntp };

void begin();                         // starts SNTP; harmless before Wi-Fi is up
void loop();                          // adopts NTP time once it arrives
void setFromServer(int64_t epochMs);  // ignored when NTP is already in use
bool isSynced();
Source source();
const char* sourceName();
int64_t uptimeMs();                   // monotonic, never wraps (esp_timer)
int64_t nowEpochMs();                 // 0 when unsynced
int64_t epochAtUptime(int64_t uptime); // 0 when unsynced
String iso8601(int64_t epochMs);      // "2026-12-10T08:02:11.123Z"

}  // namespace DeviceClock
