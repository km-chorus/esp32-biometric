#include "ApiClient.h"
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <WiFiClientSecure.h>
#include "config.h"

const char* deliveryName(Delivery d) {
  switch (d) {
    case Delivery::Delivered: return "delivered";
    case Delivery::Rejected: return "rejected (final)";
    case Delivery::Invalid: return "invalid (dropped)";
    case Delivery::AuthFailed: return "authentication failed";
    default: return "retry later";
  }
}

void ApiClient::begin(const char* baseUrl, const char* deviceId, const char* token, const char* firmwareVersion) {
  baseUrl_ = baseUrl;
  deviceId_ = deviceId;
  token_ = token;
  firmwareVersion_ = firmwareVersion;
}

// Returns the HTTP status, or a negative HTTPClient error when no answer arrived.
int ApiClient::post(const char* path, const String& body, String& response, String& transportError) {
  String url = String(baseUrl_) + path;
  HTTPClient http;
  WiFiClient plain;
  WiFiClientSecure secure;
  bool ok;
  if (url.startsWith("https://")) {
    // Development tunnels only: the certificate is NOT verified. Pin the
    // server's CA certificate (secure.setCACert) before real deployment.
    secure.setInsecure();
    ok = http.begin(secure, url);
  } else {
    ok = http.begin(plain, url);
  }
  if (!ok) {
    transportError = "invalid URL " + url;
    return -1;
  }
  http.setConnectTimeout(HTTP_TIMEOUT_MS);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Accept", "application/json");
  http.addHeader("X-Device-Id", deviceId_);
  http.addHeader("Authorization", String("Bearer ") + token_);

  int status = http.POST(body);
  if (status > 0) {
    response = http.getString();
  } else {
    transportError = HTTPClient::errorToString(status);
  }
  http.end();
  return status;
}

HeartbeatResponse ApiClient::heartbeat(uint32_t uptimeSeconds, int32_t rssi, uint16_t queued, uint32_t freeHeap) {
  JsonDocument req;
  req["firmwareVersion"] = firmwareVersion_;
  req["uptimeSeconds"] = uptimeSeconds;
  if (rssi < 0) req["wifiRssi"] = rssi;
  req["queuedEvents"] = queued;
  req["freeHeap"] = freeHeap;
  String body;
  serializeJson(req, body);

  HeartbeatResponse out;
  String response;
  out.httpStatus = post("/api/v1/device/heartbeat", body, response, out.error);
  if (out.httpStatus <= 0) return out;

  JsonDocument doc;
  if (deserializeJson(doc, response)) {
    out.error = "unreadable response";
    return out;
  }
  if (out.httpStatus == 200 && doc["success"] == true) {
    out.ok = true;
    out.serverEpochMs = doc["data"]["serverEpochMs"] | (int64_t)0;
    out.intervalSeconds = doc["data"]["heartbeatIntervalSeconds"] | 0;
    out.deviceName = (const char*)(doc["data"]["device"]["name"] | "");
  } else {
    out.error = String((const char*)(doc["error"]["code"] | "HTTP_ERROR")) + ": " + (const char*)(doc["error"]["message"] | "");
  }
  return out;
}

static Delivery classify(int status) {
  if (status == 200 || status == 201) return Delivery::Delivered;
  if (status == 422) return Delivery::Rejected;
  if (status == 401 || status == 403) return Delivery::AuthFailed;
  if (status == 400 || status == 404 || status == 413) return Delivery::Invalid;
  return Delivery::RetryLater;   // <= 0 (no answer), 408, 429, 5xx, anything unexpected
}

EventResponse ApiClient::sendEvent(const QueuedEvent& e, const String& scannedAtIso) {
  JsonDocument req;
  req["eventId"] = e.eventId;
  req["sensorTemplateId"] = e.templateId;
  req["matchScore"] = e.matchScore;
  if (scannedAtIso.length()) {
    req["scannedAt"] = scannedAtIso;
  } else {
    req["scannedAt"] = nullptr;   // the server will use its receive time
  }
  req["firmwareVersion"] = firmwareVersion_;
  String body;
  serializeJson(req, body);

  EventResponse out;
  String response;
  out.httpStatus = post("/api/v1/device/attendance-events", body, response, out.transportError);
  out.delivery = classify(out.httpStatus);
  if (out.httpStatus <= 0) return out;

  JsonDocument doc;
  if (deserializeJson(doc, response)) {
    out.message = "unreadable response";
    // A success status with an unreadable body still means "stored".
    return out;
  }
  // Success: details are in data. Rejections: in error.details.
  JsonVariantConst d = doc["data"];
  if (doc["success"] != true) d = doc["error"]["details"];
  out.outcome = (const char*)(d["outcome"] | (const char*)(doc["error"]["code"] | ""));
  out.originalOutcome = (const char*)(d["originalOutcome"] | "");
  out.message = (const char*)(d["message"] | (const char*)(doc["error"]["message"] | ""));
  out.studentName = (const char*)(d["student"]["name"] | "");
  out.admissionNumber = (const char*)(d["student"]["admissionNumber"] | "");
  out.attendanceStatus = (const char*)(d["attendance"]["status"] | "");
  out.sessionTitle = (const char*)(d["session"]["title"] | "");
  return out;
}
