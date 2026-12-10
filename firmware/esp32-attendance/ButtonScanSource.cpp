#include "ButtonScanSource.h"

void DebouncedButton::begin() {
  pinMode(pin_, INPUT_PULLUP);
  raw_ = stable_ = digitalRead(pin_);
  changedAt_ = millis();
}

bool DebouncedButton::pressed() {
  bool reading = digitalRead(pin_);
  uint32_t now = millis();
  if (reading != raw_) {          // contact moved: restart the settle timer
    raw_ = reading;
    changedAt_ = now;
  }
  if (raw_ != stable_ && (now - changedAt_) >= debounceMs_) {
    stable_ = raw_;               // held steady long enough: accept the new level
    return stable_ == LOW;        // a press starts on the falling edge only
  }
  return false;
}

ButtonScanSource::ButtonScanSource(const uint8_t* pins, const uint16_t* templateIds, uint8_t count,
                                   uint16_t debounceMs, uint16_t matchScore)
    : templateIds_(templateIds), count_(count), matchScore_(matchScore) {
  buttons_ = new DebouncedButton*[count];
  for (uint8_t i = 0; i < count; i++) buttons_[i] = new DebouncedButton(pins[i], debounceMs);
}

ButtonScanSource::~ButtonScanSource() {
  for (uint8_t i = 0; i < count_; i++) delete buttons_[i];
  delete[] buttons_;
}

void ButtonScanSource::begin() {
  for (uint8_t i = 0; i < count_; i++) buttons_[i]->begin();
}

bool ButtonScanSource::poll(ScanResult& out) {
  // Every button is polled on every call so none misses its own edge.
  bool found = false;
  for (uint8_t i = 0; i < count_; i++) {
    if (buttons_[i]->pressed() && !found) {
      out.templateId = templateIds_[i];
      out.matchScore = matchScore_;
      lastButton_ = i + 1;
      found = true;
    }
  }
  return found;
}
