#include "EventQueue.h"
#include <Preferences.h>

static const char* NVS_NAMESPACE = "evqueue";
static const uint32_t FORMAT_VERSION = 1;   // bump if QueuedEvent changes

class Guard {
 public:
  explicit Guard(SemaphoreHandle_t l) : l_(l) { xSemaphoreTake(l_, portMAX_DELAY); }
  ~Guard() { xSemaphoreGive(l_); }
 private:
  SemaphoreHandle_t l_;
};

bool EventQueue::begin(uint16_t capacity) {
  capacity_ = capacity;
  items_ = new QueuedEvent[capacity];
  lock_ = xSemaphoreCreateMutex();

  Preferences prefs;
  prefs.begin(NVS_NAMESPACE, true);
  uint32_t version = prefs.getUInt("ver", 0);
  uint16_t storedCount = prefs.getUShort("count", 0);
  size_t bytes = prefs.getBytesLength("items");
  bool usable = version == FORMAT_VERSION && storedCount <= capacity && bytes == storedCount * sizeof(QueuedEvent);
  if (usable && storedCount > 0) {
    // Persisted compacted in FIFO order, so head starts at 0.
    prefs.getBytes("items", items_, bytes);
    count_ = storedCount;
  }
  prefs.end();
  if (!usable && storedCount > 0) {
    Serial.println("[QUEUE] Stored queue has an unknown format and was ignored.");
  }
  return true;
}

void EventQueue::persistLocked() {
  // Writes the queue compacted (oldest first). At most a few KB, written only
  // when the queue changes.
  QueuedEvent* ordered = new QueuedEvent[count_ > 0 ? count_ : 1];
  for (uint16_t i = 0; i < count_; i++) ordered[i] = items_[(head_ + i) % capacity_];
  Preferences prefs;
  prefs.begin(NVS_NAMESPACE, false);
  prefs.putUInt("ver", FORMAT_VERSION);
  prefs.putUShort("count", count_);
  if (count_ > 0) {
    prefs.putBytes("items", ordered, count_ * sizeof(QueuedEvent));
  } else {
    prefs.remove("items");
  }
  prefs.end();
  delete[] ordered;
}

bool EventQueue::push(const QueuedEvent& e) {
  Guard g(lock_);
  if (count_ >= capacity_) return false;
  items_[(head_ + count_) % capacity_] = e;
  count_++;
  persistLocked();
  return true;
}

bool EventQueue::peek(QueuedEvent& out) {
  Guard g(lock_);
  if (count_ == 0) return false;
  out = items_[head_];
  return true;
}

bool EventQueue::replaceFront(const QueuedEvent& e) {
  Guard g(lock_);
  if (count_ == 0 || strcmp(items_[head_].eventId, e.eventId) != 0) return false;
  items_[head_] = e;
  persistLocked();
  return true;
}

bool EventQueue::popFront() {
  Guard g(lock_);
  if (count_ == 0) return false;
  head_ = (head_ + 1) % capacity_;
  count_--;
  persistLocked();
  return true;
}

uint16_t EventQueue::size() {
  Guard g(lock_);
  return count_;
}

void EventQueue::forEach(void (*fn)(const QueuedEvent&, uint16_t)) {
  Guard g(lock_);
  for (uint16_t i = 0; i < count_; i++) fn(items_[(head_ + i) % capacity_], i);
}
