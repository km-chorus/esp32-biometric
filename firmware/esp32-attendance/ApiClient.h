// HTTP client for the backend device API (/api/v1/device/*).
// The ESP32 talks only to this API; it never connects to the database.
//
// Every request carries the device's own credential:
//   X-Device-Id: <DEVICE_ID>
//   Authorization: Bearer <DEVICE_TOKEN>
#pragma once
#include <Arduino.h>
#include "EventQueue.h"

// What to do with a queued event after one delivery attempt.
enum class Delivery : uint8_t {
  Delivered,    // 200/201: recorded, duplicate_event or already_recorded -> remove from queue
  Rejected,     // 422: server stored it and gave a final "no" (e.g. unknown fingerprint) -> remove
  Invalid,      // 400: malformed, the server did not store it; retrying cannot help -> remove
  AuthFailed,   // 401/403: credential wrong or device disabled -> keep, pause, needs an admin
  RetryLater,   // no connection, timeout, 408, 429, 5xx -> keep and retry with the same event id
};

struct EventResponse {
  int httpStatus = 0;
  Delivery delivery = Delivery::RetryLater;
  String outcome;          // recorded, duplicate_event, already_recorded, unknown_fingerprint, ...
  String originalOutcome;  // for duplicate_event
  String message;
  String studentName;
  String admissionNumber;
  String attendanceStatus; // present / late
  String sessionTitle;
  String transportError;   // set when there was no HTTP answer
};

struct HeartbeatResponse {
  bool ok = false;
  int httpStatus = 0;
  int64_t serverEpochMs = 0;
  uint32_t intervalSeconds = 0;
  String deviceName;
  String error;
};

class ApiClient {
 public:
  void begin(const char* baseUrl, const char* deviceId, const char* token, const char* firmwareVersion);
  HeartbeatResponse heartbeat(uint32_t uptimeSeconds, int32_t rssi, uint16_t queued, uint32_t freeHeap);
  EventResponse sendEvent(const QueuedEvent& e, const String& scannedAtIso);
  const char* baseUrl() const { return baseUrl_; }

 private:
  int post(const char* path, const String& body, String& response, String& transportError);
  const char* baseUrl_ = "";
  const char* deviceId_ = "";
  const char* token_ = "";
  const char* firmwareVersion_ = "";
};

const char* deliveryName(Delivery d);
