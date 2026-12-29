#include "core/webp.hpp"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <dlfcn.h>

#if defined(__clang__)
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wmissing-field-initializers"
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
#endif
#define STB_IMAGE_WRITE_IMPLEMENTATION
#include "stb_image_write.h"
#if defined(__clang__)
#pragma clang diagnostic pop
#endif

namespace {

using WebPEncodeRGBAFn = size_t (*)(const uint8_t*, int, int, int, float, uint8_t**);
using WebPFreeFn = void (*)(void*);

struct WebpApi {
    WebPEncodeRGBAFn encodeRgba = nullptr;
    WebPFreeFn freePtr = nullptr;

    WebpApi() {
        void* handle = dlopen("libwebp.so.7", RTLD_LAZY);
        if (!handle) handle = dlopen("libwebp.so", RTLD_LAZY);
        if (!handle) return;
        encodeRgba = reinterpret_cast<WebPEncodeRGBAFn>(dlsym(handle, "WebPEncodeRGBA"));
        freePtr = reinterpret_cast<WebPFreeFn>(dlsym(handle, "WebPFree"));
        if (!encodeRgba || !freePtr) {
            encodeRgba = nullptr;
            freePtr = nullptr;
        }
    }
};

const WebpApi& webpApi() {
    static const WebpApi api;
    return api;
}

void downscaleRgba(const std::vector<uint8_t>& src,
                   int sw,
                   int sh,
                   int maxDim,
                   std::vector<uint8_t>& dst,
                   int& dw,
                   int& dh) {
    if (sw <= maxDim && sh <= maxDim) {
        dw = sw;
        dh = sh;
        dst = src;
        return;
    }

    if (sw >= sh) {
        dw = maxDim;
        dh = std::max(1, static_cast<int>(std::lround(static_cast<double>(sh) * maxDim / sw)));
    } else {
        dh = maxDim;
        dw = std::max(1, static_cast<int>(std::lround(static_cast<double>(sw) * maxDim / sh)));
    }

    dst.assign(static_cast<size_t>(dw) * static_cast<size_t>(dh) * 4, 0);
    double sx = static_cast<double>(sw) / dw;
    double sy = static_cast<double>(sh) / dh;

    for (int y = 0; y < dh; ++y) {
        int y0 = static_cast<int>(std::floor(y * sy));
        int y1 = std::min(sh, std::max(y0 + 1, static_cast<int>(std::ceil((y + 1) * sy))));
        for (int x = 0; x < dw; ++x) {
            int x0 = static_cast<int>(std::floor(x * sx));
            int x1 = std::min(sw, std::max(x0 + 1, static_cast<int>(std::ceil((x + 1) * sx))));

            double rSum = 0.0, gSum = 0.0, bSum = 0.0, aSum = 0.0;
            double rPlain = 0.0, gPlain = 0.0, bPlain = 0.0;
            int count = 0;
            for (int py = y0; py < y1; ++py) {
                for (int px = x0; px < x1; ++px) {
                    size_t idx = (static_cast<size_t>(py) * static_cast<size_t>(sw) +
                                  static_cast<size_t>(px)) *
                                 4;
                    double a = src[idx + 3] / 255.0;
                    rSum += src[idx + 0] * a;
                    gSum += src[idx + 1] * a;
                    bSum += src[idx + 2] * a;
                    aSum += a;
                    rPlain += src[idx + 0];
                    gPlain += src[idx + 1];
                    bPlain += src[idx + 2];
                    ++count;
                }
            }

            size_t outIdx =
                (static_cast<size_t>(y) * static_cast<size_t>(dw) + static_cast<size_t>(x)) * 4;
            if (aSum > 1e-6) {
                dst[outIdx + 0] = static_cast<uint8_t>(std::clamp(std::lround(rSum / aSum), 0L, 255L));
                dst[outIdx + 1] = static_cast<uint8_t>(std::clamp(std::lround(gSum / aSum), 0L, 255L));
                dst[outIdx + 2] = static_cast<uint8_t>(std::clamp(std::lround(bSum / aSum), 0L, 255L));
            } else if (count > 0) {
                dst[outIdx + 0] =
                    static_cast<uint8_t>(std::clamp(std::lround(rPlain / count), 0L, 255L));
                dst[outIdx + 1] =
                    static_cast<uint8_t>(std::clamp(std::lround(gPlain / count), 0L, 255L));
                dst[outIdx + 2] =
                    static_cast<uint8_t>(std::clamp(std::lround(bPlain / count), 0L, 255L));
            }
            dst[outIdx + 3] = static_cast<uint8_t>(
                std::clamp(std::lround((aSum / std::max(1, count)) * 255.0), 0L, 255L));
        }
    }
}

} // namespace

bool webpEncoderAvailable() { return webpApi().encodeRgba != nullptr; }

bool writeRgbaDirect(const std::string& path,
                     const std::vector<uint8_t>& rgba,
                     int width,
                     int height,
                     float quality,
                     bool* wroteWebp) {
    const auto& api = webpApi();
    if (api.encodeRgba) {
        uint8_t* encoded = nullptr;
        size_t sz = api.encodeRgba(rgba.data(), width, height, width * 4, quality, &encoded);
        if (sz == 0 || !encoded) return false;
        FILE* f = std::fopen(path.c_str(), "wb");
        bool ok = false;
        if (f) {
            ok = std::fwrite(encoded, 1, sz, f) == sz;
            std::fclose(f);
        }
        api.freePtr(encoded);
        if (wroteWebp) *wroteWebp = true;
        return ok;
    }

    if (wroteWebp) *wroteWebp = false;
    return stbi_write_png(path.c_str(), width, height, 4, rgba.data(), width * 4) != 0;
}

bool writeThumbnailRgba(const std::string& path,
                        const std::vector<uint8_t>& rgba,
                        int srcW,
                        int srcH,
                        int maxDim,
                        float quality,
                        bool* wroteWebp) {
    std::vector<uint8_t> scaled;
    int dw = 0, dh = 0;
    downscaleRgba(rgba, srcW, srcH, maxDim, scaled, dw, dh);
    return writeRgbaDirect(path, scaled, dw, dh, quality, wroteWebp);
}
