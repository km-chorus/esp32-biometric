// Copy to secrets.h and fill in, or let the server generate it:
//   npm run device:register -- --uid WOKWI-ESP32-01 --name "Wokwi simulator" --simulated --secrets firmware/esp32-attendance/secrets.h
// The token is the device's credential: the device id alone is not enough.
#pragma once

#define DEVICE_ID    "WOKWI-ESP32-01"
#define DEVICE_TOKEN "dvt_replace_with_the_token_printed_by_device_register"
