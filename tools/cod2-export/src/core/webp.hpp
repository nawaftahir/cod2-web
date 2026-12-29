#pragma once

#include <cstdint>
#include <string>
#include <vector>

bool webpEncoderAvailable();

// Downscales RGBA8 preserving alpha without dark halos, then writes WebP (or PNG fallback).
bool writeThumbnailRgba(const std::string& path,
                        const std::vector<uint8_t>& rgba,
                        int srcW,
                        int srcH,
                        int maxDim,
                        float quality,
                        bool* wroteWebp = nullptr);

// Writes already-sized RGBA8 pixels directly as WebP (or PNG fallback).
bool writeRgbaDirect(const std::string& path,
                     const std::vector<uint8_t>& rgba,
                     int width,
                     int height,
                     float quality,
                     bool* wroteWebp = nullptr);
