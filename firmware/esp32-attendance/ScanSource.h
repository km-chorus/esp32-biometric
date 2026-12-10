// Where fingerprint "matches" come from.
//
// The rest of the firmware only sees ScanSource. Today the source is
// ButtonScanSource: a button press STANDS IN for a match and reports a fixed
// template slot. It performs no biometric matching of any kind.
//
// Later, a UartScanSource (e.g. R307/AS608 over Serial2) will implement the
// same interface: poll the sensor, and when the sensor itself reports a
// match, return its template slot and confidence score. Nothing else in the
// firmware has to change.
#pragma once
#include <Arduino.h>

struct ScanResult {
  uint16_t templateId;   // sensor template slot (what the backend enrollment maps to a student)
  uint16_t matchScore;   // sensor confidence; fixed in the simulation
};

class ScanSource {
 public:
  virtual ~ScanSource() {}
  virtual void begin() = 0;
  // Non-blocking. Returns true once per detected match and fills `out`.
  virtual bool poll(ScanResult& out) = 0;
  // Short label for logs, e.g. "button simulation".
  virtual const char* describe() const = 0;
};
