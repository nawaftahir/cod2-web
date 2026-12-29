#pragma once

#include <cstdint>
#include <string>
#include <vector>

struct IwiDecoded {
    int width = 0;
    int height = 0;
    int depth = 1;
    int faces = 1;
    int mipCount = 1;
    uint8_t format = 0;
    uint8_t flags = 0;
    // 0 = Opaque, 1 = Cutout (binary alpha), 2 = Translucent (smooth alpha)
    uint8_t alphaMode = 0;
    // If faces == 6, rgba holds a 3x2 contact sheet (outWidth = width*3, outHeight = height*2),
    // while width/height retain the per-face dimensions.
    int outWidth = 0;
    int outHeight = 0;
    std::vector<uint8_t> rgba;
    std::string errorReason;

    bool ok() const {
        return errorReason.empty() && outWidth > 0 && outHeight > 0 &&
               rgba.size() == static_cast<size_t>(outWidth) * static_cast<size_t>(outHeight) * 4;
    }
};

IwiDecoded decodeIwi(const std::vector<uint8_t>& bytes,
                     bool reconstructGggrNormal,
                     bool opaquePreview = false);
