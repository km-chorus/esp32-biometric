// FIFO of scan events waiting to be delivered, persisted in flash (NVS) so a
// network outage, or a reboot during one, does not lose them.
//
// An event leaves the queue only when the server has answered for it
// (recorded, duplicate, or a final rejection). Until then it is retried with
// the SAME event id, which the server uses to discard duplicates, so
// retrying is always safe.
//
// Thread-safe: the main loop pushes, the network task peeks/pops.
#pragma once
#include <Arduino.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>

struct QueuedEvent {
  char eventId[37];          // UUID v4, generated once at capture time
  uint16_t templateId;
  uint16_t matchScore;
  int64_t scannedAtMs;       // epoch ms; 0 if the clock was not synced at capture
  int64_t capturedUptimeMs;  // to back-fill scannedAtMs once the clock syncs
  uint32_t bootId;           // uptime only means something within the same boot
  uint16_t attempts;
};

class EventQueue {
 public:
  bool begin(uint16_t capacity);   // loads persisted events
  bool push(const QueuedEvent& e); // false when full (the event is NOT stored)
  bool peek(QueuedEvent& out);
  bool replaceFront(const QueuedEvent& e);
  bool popFront();
  uint16_t size();
  uint16_t capacity() const { return capacity_; }
  void forEach(void (*fn)(const QueuedEvent&, uint16_t index));

 private:
  void persistLocked();
  QueuedEvent* items_ = nullptr;
  uint16_t capacity_ = 0;
  uint16_t head_ = 0;
  uint16_t count_ = 0;
  SemaphoreHandle_t lock_ = nullptr;
};
