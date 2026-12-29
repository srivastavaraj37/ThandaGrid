// Copy this file to secrets.h and fill in your own values. secrets.h is git-ignored, never commit it.
#pragma once

#define WIFI_SSID        "your-wifi-name"
#define WIFI_PASSWORD    "your-wifi-password"

// EMQX Cloud Serverless deployment (Overview -> Connection information). MQTT over TLS on port 8883.
#define MQTT_HOST        "xxxxxxxx.ala.asia-southeast1.emqxsl.com"
#define MQTT_PORT        8883
#define MQTT_USER        "thandapuck-device"
#define MQTT_PASSWORD    "device-password"

// The web app (Vercel) telemetry endpoint and the shared secret set as TELEMETRY_SECRET on the server.
#define API_TELEMETRY_URL "https://your-app.vercel.app/api/telemetry"
#define API_SECRET        "same-value-as-TELEMETRY_SECRET"

// The live line over port 443, for routers that block MQTT (tg_line.h). Both are public values of the Supabase project:
// the host of its address and its public (anon) key. Leave them out and the puck uses MQTT only.
// #define LINE_HOST      "xxxxxxxx.supabase.co"
// #define LINE_KEY       "public anon key"
