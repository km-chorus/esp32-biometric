// Simulated fingerprint scans: each push button stands for one enrolled
// finger (sensor template slot). This is NOT fingerprint recognition.
#pragma once
#include "ScanSource.h"

// A push button wired GPIO -> button -> GND, read with the internal pull-up.
// Reports one press per stable HIGH->LOW transition, ignoring contact bounce.
class DebouncedButton {
 public:
  DebouncedButton(uint8_t pin, uint16_t debounceMs) : pin_(pin), debounceMs_(debounceMs) {}
  void begin();
  bool pressed();   // true once, when a debounced press starts
  uint8_t pin() const { return pin_; }

 private:
  uint8_t pin_;
  uint16_t debounceMs_;
  bool raw_ = HIGH;
  bool stable_ = HIGH;
  uint32_t changedAt_ = 0;
};

class ButtonScanSource : public ScanSource {
 public:
  ButtonScanSource(const uint8_t* pins, const uint16_t* templateIds, uint8_t count, uint16_t debounceMs, uint16_t matchScore);
  ~ButtonScanSource();
  void begin() override;
  bool poll(ScanResult& out) override;
  const char* describe() const override { return "push-button simulation (no biometric matching)"; }
  // Index of the button behind the last result, for log messages (1-based).
  uint8_t lastButton() const { return lastButton_; }

 private:
  DebouncedButton** buttons_;
  const uint16_t* templateIds_;
  uint8_t count_;
  uint16_t matchScore_;
  uint8_t lastButton_ = 0;
};
