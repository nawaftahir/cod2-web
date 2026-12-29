#include "formats/iwi.hpp"
#include "formats/iwi_wavelet_tables.h"

#include <algorithm>
#include <cmath>
#include <cstring>

namespace {

constexpr size_t kHeaderSize = 28;
constexpr uint8_t kFlagNoMipmaps = 0x02;
constexpr uint8_t kFlagCube = 0x04;

uint16_t rd16(const uint8_t* p) {
    return static_cast<uint16_t>(p[0] | (p[1] << 8));
}

int countMipmaps(int width, int height, int depth, uint8_t flags) {
    if (flags & kFlagNoMipmaps) return 1;
    int count = 1;
    for (int sz = 1; sz < width || sz < height || sz < depth; sz *= 2) ++count;
    return count;
}

size_t levelSize(uint8_t format, int w, int h) {
    switch (format) {
        case 1: return static_cast<size_t>(w) * static_cast<size_t>(h) * 4;
        case 2: return static_cast<size_t>(w) * static_cast<size_t>(h) * 3;
        case 3: return static_cast<size_t>(w) * static_cast<size_t>(h) * 2;
        case 4:
        case 5: return static_cast<size_t>(w) * static_cast<size_t>(h);
        case 11:
            return static_cast<size_t>(std::max(1, (w + 3) >> 2)) *
                   static_cast<size_t>(std::max(1, (h + 3) >> 2)) * 8;
        case 12:
        case 13:
            return static_cast<size_t>(std::max(1, (w + 3) >> 2)) *
                   static_cast<size_t>(std::max(1, (h + 3) >> 2)) * 16;
        default: return 0;
    }
}

struct Color8 {
    uint8_t r, g, b, a;
};

Color8 rgb565(uint16_t c) {
    uint8_t r = static_cast<uint8_t>((c >> 11) & 31);
    uint8_t g = static_cast<uint8_t>((c >> 5) & 63);
    uint8_t b = static_cast<uint8_t>(c & 31);
    return {
        static_cast<uint8_t>((r << 3) | (r >> 2)),
        static_cast<uint8_t>((g << 2) | (g >> 4)),
        static_cast<uint8_t>((b << 3) | (b >> 2)),
        255,
    };
}

Color8 lerp2(Color8 a, Color8 b) {
    return {
        static_cast<uint8_t>((2 * a.r + b.r) / 3),
        static_cast<uint8_t>((2 * a.g + b.g) / 3),
        static_cast<uint8_t>((2 * a.b + b.b) / 3),
        255,
    };
}

Color8 lerp1(Color8 a, Color8 b) {
    return {
        static_cast<uint8_t>((a.r + b.r) / 2),
        static_cast<uint8_t>((a.g + b.g) / 2),
        static_cast<uint8_t>((a.b + b.b) / 2),
        255,
    };
}

void decodeDxt1Block(const uint8_t* src, Color8 out[16], bool punchAlpha) {
    uint16_t c0 = rd16(src);
    uint16_t c1 = rd16(src + 2);
    uint32_t lu = static_cast<uint32_t>(src[4]) |
                  (static_cast<uint32_t>(src[5]) << 8) |
                  (static_cast<uint32_t>(src[6]) << 16) |
                  (static_cast<uint32_t>(src[7]) << 24);
    Color8 pal[4];
    pal[0] = rgb565(c0);
    pal[1] = rgb565(c1);
    if (c0 > c1 || !punchAlpha) {
        pal[2] = lerp2(pal[0], pal[1]);
        pal[3] = lerp2(pal[1], pal[0]);
    } else {
        pal[2] = lerp1(pal[0], pal[1]);
        pal[3] = {0, 0, 0, 0};
    }
    for (int i = 0; i < 16; ++i) out[i] = pal[(lu >> (i * 2)) & 3];
}

void decodeDxt3Block(const uint8_t* src, Color8 out[16]) {
    Color8 rgb[16];
    decodeDxt1Block(src + 8, rgb, false);
    for (int i = 0; i < 16; ++i) {
        uint8_t a = (i & 1) ? ((src[i / 2] >> 4) & 0xF) : (src[i / 2] & 0xF);
        out[i] = {rgb[i].r, rgb[i].g, rgb[i].b, static_cast<uint8_t>(a * 17)};
    }
}

void decodeDxt5Block(const uint8_t* src, Color8 out[16]) {
    Color8 rgb[16];
    decodeDxt1Block(src + 8, rgb, false);
    uint8_t a0 = src[0], a1 = src[1], apal[8];
    apal[0] = a0;
    apal[1] = a1;
    if (a0 > a1) {
        for (int i = 2; i < 8; ++i) apal[i] = static_cast<uint8_t>(((8 - i) * a0 + (i - 1) * a1) / 7);
    } else {
        for (int i = 2; i < 6; ++i) apal[i] = static_cast<uint8_t>(((6 - i) * a0 + (i - 1) * a1) / 5);
        apal[6] = 0;
        apal[7] = 255;
    }
    uint64_t bits = 0;
    for (int i = 0; i < 6; ++i) bits |= static_cast<uint64_t>(src[2 + i]) << (i * 8);
    for (int i = 0; i < 16; ++i) {
        out[i] = {rgb[i].r, rgb[i].g, rgb[i].b, apal[(bits >> (i * 3)) & 7]};
    }
}

std::vector<uint8_t> decodeDxtSurface(const uint8_t* src, int w, int h, int dxtType) {
    int bw = std::max(1, (w + 3) >> 2);
    int bh = std::max(1, (h + 3) >> 2);
    size_t blockBytes = (dxtType == 1) ? 8 : 16;
    std::vector<uint8_t> rgba(static_cast<size_t>(w) * static_cast<size_t>(h) * 4, 255);
    for (int by = 0; by < bh; ++by) {
        for (int bx = 0; bx < bw; ++bx) {
            Color8 block[16];
            if (dxtType == 1) decodeDxt1Block(src, block, true);
            else if (dxtType == 3) decodeDxt3Block(src, block);
            else decodeDxt5Block(src, block);
            src += blockBytes;
            for (int py = 0; py < 4; ++py) {
                for (int px = 0; px < 4; ++px) {
                    int ix = bx * 4 + px;
                    int iy = by * 4 + py;
                    if (ix >= w || iy >= h) continue;
                    const Color8& c = block[py * 4 + px];
                    size_t idx = (static_cast<size_t>(iy) * static_cast<size_t>(w) +
                                  static_cast<size_t>(ix)) *
                                 4;
                    rgba[idx + 0] = c.r;
                    rgba[idx + 1] = c.g;
                    rgba[idx + 2] = c.b;
                    rgba[idx + 3] = c.a;
                }
            }
        }
    }
    return rgba;
}

std::vector<uint8_t> pixelsToRgba(uint8_t format, const uint8_t* src, int w, int h) {
    size_t count = static_cast<size_t>(w) * static_cast<size_t>(h);
    std::vector<uint8_t> out(count * 4, 255);
    for (size_t i = 0; i < count; ++i) {
        size_t d = i * 4;
        switch (format) {
            case 1: // ARGB32 (BGRA)
                out[d + 0] = src[i * 4 + 2];
                out[d + 1] = src[i * 4 + 1];
                out[d + 2] = src[i * 4 + 0];
                out[d + 3] = src[i * 4 + 3];
                break;
            case 2: // RGB24 (BGR)
                out[d + 0] = src[i * 3 + 2];
                out[d + 1] = src[i * 3 + 1];
                out[d + 2] = src[i * 3 + 0];
                out[d + 3] = 255;
                break;
            case 3: // A8L8
                out[d + 0] = out[d + 1] = out[d + 2] = src[i * 2];
                out[d + 3] = src[i * 2 + 1];
                break;
            case 4: // L8
                out[d + 0] = out[d + 1] = out[d + 2] = src[i];
                out[d + 3] = 255;
                break;
            case 5: // A8
                out[d + 0] = out[d + 1] = out[d + 2] = 255;
                out[d + 3] = src[i];
                break;
            default:
                break;
        }
    }
    return out;
}

// CoD2 PC wavelet decoder matching cod2engine/archive/mp-1.3/src/gfx_d3d/r_image_wavelet.cpp.
struct WaveletDecode {
    uint16_t value = 0;
    uint16_t bit = 0;
    const uint8_t* data = nullptr;
    const uint8_t* end = nullptr;
    int width = 0;
    int height = 0;
    int channels = 0;
    int bpp = 0;
    int mipLevel = 0;
    bool dataInitialized = false;
};

void waveletConsumeBits(uint16_t bitCount, WaveletDecode& d) {
    d.value = static_cast<uint16_t>(d.value >> bitCount);
    uint32_t bytes = 0;
    for (int i = 0; i < 4; ++i) {
        if (d.data + i < d.end) bytes |= static_cast<uint32_t>(d.data[i]) << (i * 8);
    }
    d.value = static_cast<uint16_t>(d.value | ((bytes >> d.bit) << (16 - bitCount)));
    d.bit = static_cast<uint16_t>(d.bit + bitCount);
    d.data += (d.bit >> 3);
    d.bit &= 7;
}

int waveletDecodeValue(const WaveletHuffmanDecode* table,
                       uint16_t bitCount,
                       int bias,
                       WaveletDecode& d) {
    int index = d.value & 0xFFF;
    waveletConsumeBits(table[index].bits, d);
    int val = table[index].value;
    if (val == -32768) {
        val = (d.value & ((1 << bitCount) - 1)) - bias;
        waveletConsumeBits(bitCount, d);
    }
    return val;
}

void waveletAddDelta(uint8_t* inout, int size, WaveletDecode& d) {
    int index = 0;
    if (d.channels == d.bpp) {
        int remaining = size * d.channels;
        while (remaining-- > 0) {
            int delta = waveletDecodeValue(waveletDecodeAlpha, 9, 255, d);
            *inout = static_cast<uint8_t>(*inout + delta);
            ++inout;
        }
    } else {
        while (size-- > 0) {
            for (int c = 0; c < d.channels; ++c) {
                int delta = waveletDecodeValue(waveletDecodeAlpha, 9, 255, d);
                inout[index] = static_cast<uint8_t>(inout[index] + delta);
                ++index;
            }
            inout[index++] = 255;
        }
    }
}

void waveletDecompressLevel(uint8_t* src, uint8_t* dst, WaveletDecode& d) {
    int coeff[4][3];
    int w = d.width >> d.mipLevel;
    int h = d.height >> d.mipLevel;
    if (w > 1 && h > 1) {
        if (!d.dataInitialized) {
            uint8_t b0 = (d.data < d.end) ? d.data[0] : 0;
            uint8_t b1 = (d.data + 1 < d.end) ? d.data[1] : 0;
            d.value = static_cast<uint16_t>(b0 | (b1 << 8));
            d.bit = 0;
            d.data += 2;
            d.dataInitialized = true;
        }
        int bpp = d.bpp;
        int stride = w * bpp;
        int alpha0 = bpp - 1;
        int alpha1 = 2 * bpp - 1;
        bool needsMipDelta = (d.value & 1) != 0;
        waveletConsumeBits(1, d);
        if (needsMipDelta) waveletAddDelta(src, (w * h) / 4, d);

        for (int y = 0; y < h; y += 2) {
            for (int x = 0; x < w; x += 2) {
                if (d.channels != 1) {
                    int parity = d.value & 1;
                    waveletConsumeBits(1, d);
                    coeff[0][0] = waveletDecodeValue(waveletDecodeBlue, 9, 255, d);
                    coeff[0][1] = waveletDecodeValue(waveletDecodeBlue, 9, 255, d);
                    coeff[0][2] = waveletDecodeValue(waveletDecodeBlue, 9, 255, d);
                    int base = 2 * src[0];
                    dst[0] = static_cast<uint8_t>(
                        parity + ((coeff[0][2] + coeff[0][1] + coeff[0][0] + base) >> 1));
                    dst[bpp] = static_cast<uint8_t>(
                        (coeff[0][0] + base - (coeff[0][2] + coeff[0][1])) >> 1);
                    dst[stride] = static_cast<uint8_t>(
                        (coeff[0][1] - coeff[0][2] + base - coeff[0][0]) >> 1);
                    dst[stride + bpp] = static_cast<uint8_t>(
                        (base - coeff[0][0] - (coeff[0][1] - coeff[0][2])) >> 1);

                    if (d.channels >= 3) {
                        parity = d.value & 1;
                        waveletConsumeBits(1, d);
                        coeff[1][0] =
                            coeff[0][0] + waveletDecodeValue(waveletDecodeRedGreen, 10, 510, d);
                        coeff[1][1] =
                            coeff[0][1] + waveletDecodeValue(waveletDecodeRedGreen, 10, 510, d);
                        coeff[1][2] =
                            coeff[0][2] + waveletDecodeValue(waveletDecodeRedGreen, 10, 510, d);
                        base = 2 * src[1];
                        dst[1] = static_cast<uint8_t>(
                            parity + ((coeff[1][2] + coeff[1][1] + coeff[1][0] + base) >> 1));
                        dst[bpp + 1] = static_cast<uint8_t>(
                            (coeff[1][0] + base - (coeff[1][2] + coeff[1][1])) >> 1);
                        dst[stride + 1] = static_cast<uint8_t>(
                            (coeff[1][1] - coeff[1][2] + base - coeff[1][0]) >> 1);
                        dst[stride + bpp + 1] = static_cast<uint8_t>(
                            (base - coeff[1][0] - (coeff[1][1] - coeff[1][2])) >> 1);

                        parity = d.value & 1;
                        waveletConsumeBits(1, d);
                        coeff[2][0] =
                            coeff[0][0] + waveletDecodeValue(waveletDecodeRedGreen, 10, 510, d);
                        coeff[2][1] =
                            coeff[0][1] + waveletDecodeValue(waveletDecodeRedGreen, 10, 510, d);
                        coeff[2][2] =
                            coeff[0][2] + waveletDecodeValue(waveletDecodeRedGreen, 10, 510, d);
                        base = 2 * src[2];
                        dst[2] = static_cast<uint8_t>(
                            parity + ((coeff[2][2] + coeff[2][1] + coeff[2][0] + base) >> 1));
                        dst[bpp + 2] = static_cast<uint8_t>(
                            (coeff[2][0] + base - (coeff[2][2] + coeff[2][1])) >> 1);
                        dst[stride + 2] = static_cast<uint8_t>(
                            (coeff[2][1] - coeff[2][2] + base - coeff[2][0]) >> 1);
                        dst[stride + bpp + 2] = static_cast<uint8_t>(
                            (base - coeff[2][0] - (coeff[2][1] - coeff[2][2])) >> 1);
                    }
                }
                if (d.channels != 3) {
                    int parity = d.value & 1;
                    waveletConsumeBits(1, d);
                    coeff[3][0] = waveletDecodeValue(waveletDecodeAlpha, 9, 255, d);
                    coeff[3][1] = waveletDecodeValue(waveletDecodeAlpha, 9, 255, d);
                    coeff[3][2] = waveletDecodeValue(waveletDecodeAlpha, 9, 255, d);
                    int base = 2 * src[alpha0];
                    dst[alpha0] = static_cast<uint8_t>(
                        parity + ((coeff[3][2] + coeff[3][1] + coeff[3][0] + base) >> 1));
                    dst[alpha1] = static_cast<uint8_t>(
                        (coeff[3][0] + base - (coeff[3][2] + coeff[3][1])) >> 1);
                    dst[stride + alpha0] = static_cast<uint8_t>(
                        (coeff[3][1] - coeff[3][2] + base - coeff[3][0]) >> 1);
                    dst[stride + alpha1] = static_cast<uint8_t>(
                        (base - coeff[3][0] - (coeff[3][1] - coeff[3][2])) >> 1);
                } else if (d.channels != d.bpp) {
                    dst[alpha0] = 255;
                    dst[alpha1] = 255;
                    dst[stride + alpha0] = 255;
                    dst[stride + alpha1] = 255;
                }
                src += bpp;
                dst += 2 * bpp;
            }
            dst += stride;
        }
    } else {
        if (w < 1) w = 1;
        if (h < 1) h = 1;
        int size = w + h - 1;
        while (size-- > 0) {
            for (int c = 0; c < d.channels; ++c) {
                *dst++ = (d.data < d.end) ? *d.data++ : 0;
            }
            if (d.bpp != d.channels) *dst++ = 255;
        }
    }
}

std::vector<std::vector<uint8_t>> decodeWaveletFaces(uint8_t format,
                                                     const uint8_t* payload,
                                                     size_t payloadLen,
                                                     int w,
                                                     int h,
                                                     int mipCount,
                                                     int faces) {
    int channels = 4;
    if (format == 6) channels = 4;
    else if (format == 7) channels = 3;
    else if (format == 8) channels = 2;
    else channels = 1;
    int bpp = (channels == 3) ? 4 : channels;

    WaveletDecode dec;
    dec.data = payload;
    dec.end = payload + payloadLen;
    dec.width = w;
    dec.height = h;
    dec.channels = channels;
    dec.bpp = bpp;

    size_t totalSize = static_cast<size_t>(w) * static_cast<size_t>(h) * static_cast<size_t>(bpp);
    std::vector<std::vector<uint8_t>> bufs(static_cast<size_t>(faces),
                                           std::vector<uint8_t>(totalSize, 0));
    std::vector<uint8_t*> curPtr(static_cast<size_t>(faces), nullptr);

    for (dec.mipLevel = mipCount - 1; dec.mipLevel >= 0; --dec.mipLevel) {
        int lw = std::max(1, w >> dec.mipLevel);
        int lh = std::max(1, h >> dec.mipLevel);
        size_t sz = static_cast<size_t>(lw) * static_cast<size_t>(lh) * static_cast<size_t>(bpp);
        for (int f = 0; f < faces; ++f) {
            uint8_t* prev = curPtr[static_cast<size_t>(f)];
            uint8_t* next = bufs[static_cast<size_t>(f)].data() + totalSize - sz;
            curPtr[static_cast<size_t>(f)] = next;
            waveletDecompressLevel(prev, next, dec);
        }
    }

    uint8_t rawFmt = static_cast<uint8_t>(format - 5);
    std::vector<std::vector<uint8_t>> out(static_cast<size_t>(faces));
    for (int f = 0; f < faces; ++f) {
        if (format == 7) rawFmt = 1;
        out[static_cast<size_t>(f)] =
            pixelsToRgba(rawFmt, curPtr[static_cast<size_t>(f)], w, h);
    }
    return out;
}

void reconstructGggr(std::vector<uint8_t>& rgba) {
    for (size_t i = 0; i < rgba.size(); i += 4) {
        float nx = (rgba[i + 3] / 255.0f) * 2.0f - 1.0f;
        float ny = (rgba[i + 1] / 255.0f) * 2.0f - 1.0f;
        float nz2 = 1.0f - nx * nx - ny * ny;
        float nz = nz2 > 0.0f ? std::sqrt(nz2) : 0.0f;
        rgba[i + 0] =
            static_cast<uint8_t>(std::clamp(std::lround((nx * 0.5f + 0.5f) * 255.0f), 0L, 255L));
        rgba[i + 1] =
            static_cast<uint8_t>(std::clamp(std::lround((ny * 0.5f + 0.5f) * 255.0f), 0L, 255L));
        rgba[i + 2] =
            static_cast<uint8_t>(std::clamp(std::lround((nz * 0.5f + 0.5f) * 255.0f), 0L, 255L));
        rgba[i + 3] = 255;
    }
}

void composeCubemapSheet(const std::vector<std::vector<uint8_t>>& faceRgba,
                         int w,
                         int h,
                         std::vector<uint8_t>& out,
                         int& outW,
                         int& outH) {
    outW = w * 3;
    outH = h * 2;
    out.assign(static_cast<size_t>(outW) * static_cast<size_t>(outH) * 4, 255);
    for (int f = 0; f < 6; ++f) {
        int gx = f % 3;
        int gy = f / 3;
        const auto& src = faceRgba[static_cast<size_t>(f)];
        for (int y = 0; y < h; ++y) {
            size_t dstRow = (static_cast<size_t>(gy * h + y) * static_cast<size_t>(outW) +
                             static_cast<size_t>(gx * w)) *
                            4;
            size_t srcRow = static_cast<size_t>(y) * static_cast<size_t>(w) * 4;
            std::memcpy(out.data() + dstRow, src.data() + srcRow, static_cast<size_t>(w) * 4);
        }
    }
}

uint8_t classifyAlphaMode(const std::vector<uint8_t>& rgba) {
    size_t total = rgba.size() / 4;
    if (total == 0) return 0;
    size_t nonOpaque = 0;
    size_t nearZero = 0;
    size_t midAlpha = 0;
    for (size_t i = 3; i < rgba.size(); i += 4) {
        uint8_t a = rgba[i];
        if (a < 252) {
            ++nonOpaque;
            if (a <= 20) ++nearZero;
            else if (a < 235) ++midAlpha;
        }
    }
    if (nonOpaque == 0) return 0; // Opaque
    if (midAlpha == 0) return 1;  // Strictly binary cutout (e.g. DXT1 punch-through)
    if (nearZero > midAlpha * 2 && (midAlpha * 100) < (total * 3)) {
        return 1; // Alpha-tested foliage/fence cutout with narrow DXT5 edge interpolation
    }
    return 2; // Translucent gradient (glass, smoke, decals, HUD)
}

} // namespace

IwiDecoded decodeIwi(const std::vector<uint8_t>& bytes,
                     bool reconstructGggrNormal,
                     bool opaquePreview) {
    IwiDecoded res;
    if (bytes.size() < kHeaderSize) {
        res.errorReason = "too_small";
        return res;
    }
    if (std::memcmp(bytes.data(), "IWi", 3) != 0) {
        res.errorReason = "invalid_magic";
        return res;
    }
    if (bytes[3] != 5 && bytes[3] != 6) {
        res.errorReason = "unsupported_version";
        return res;
    }

    res.format = bytes[4];
    res.flags = bytes[5];
    res.width = rd16(bytes.data() + 6);
    res.height = rd16(bytes.data() + 8);
    res.depth = std::max(1, static_cast<int>(rd16(bytes.data() + 10)));
    if (res.width <= 0 || res.height <= 0 || res.width > 16384 || res.height > 16384) {
        res.errorReason = "invalid_dimensions";
        return res;
    }
    if (res.format < 1 || res.format > 13) {
        res.errorReason = "unsupported_format";
        return res;
    }

    res.mipCount = countMipmaps(res.width, res.height, res.depth, res.flags);
    size_t dataSize = bytes.size() - kHeaderSize;

    std::vector<std::vector<uint8_t>> faceRgba;
    if (res.format >= 6 && res.format <= 10) {
        res.faces = (res.flags & kFlagCube) ? 6 : 1;
        faceRgba = decodeWaveletFaces(res.format, bytes.data() + kHeaderSize, dataSize,
                                      res.width, res.height, res.mipCount, res.faces);
    } else {
        size_t perFace = 0;
        for (int level = 0; level < res.mipCount; ++level) {
            perFace += levelSize(res.format, std::max(1, res.width >> level),
                                 std::max(1, res.height >> level));
        }
        res.faces = ((res.flags & kFlagCube) || (perFace > 0 && dataSize >= perFace * 6)) ? 6 : 1;

        size_t offset = kHeaderSize;
        for (int level = res.mipCount - 1; level >= 1; --level) {
            size_t sz = levelSize(res.format, std::max(1, res.width >> level),
                                  std::max(1, res.height >> level));
            offset += sz * static_cast<size_t>(res.faces);
        }

        size_t baseSz = levelSize(res.format, res.width, res.height);
        if (offset + baseSz * static_cast<size_t>(res.faces) > bytes.size()) {
            if (baseSz * static_cast<size_t>(res.faces) <= dataSize) {
                offset = bytes.size() - baseSz * static_cast<size_t>(res.faces);
            } else {
                res.errorReason = "truncated_payload";
                return res;
            }
        }

        faceRgba.resize(static_cast<size_t>(res.faces));
        for (int f = 0; f < res.faces; ++f) {
            const uint8_t* ptr = bytes.data() + offset + baseSz * static_cast<size_t>(f);
            if (res.format == 11) faceRgba[static_cast<size_t>(f)] = decodeDxtSurface(ptr, res.width, res.height, 1);
            else if (res.format == 12) faceRgba[static_cast<size_t>(f)] = decodeDxtSurface(ptr, res.width, res.height, 3);
            else if (res.format == 13) faceRgba[static_cast<size_t>(f)] = decodeDxtSurface(ptr, res.width, res.height, 5);
            else faceRgba[static_cast<size_t>(f)] = pixelsToRgba(res.format, ptr, res.width, res.height);
        }
    }

    if (res.faces == 6) {
        composeCubemapSheet(faceRgba, res.width, res.height, res.rgba, res.outWidth, res.outHeight);
    } else {
        res.outWidth = res.width;
        res.outHeight = res.height;
        res.rgba = std::move(faceRgba[0]);
    }

    if (reconstructGggrNormal && res.faces == 1) {
        reconstructGggr(res.rgba);
        res.alphaMode = 0;
    } else if (opaquePreview) {
        for (size_t i = 3; i < res.rgba.size(); i += 4) res.rgba[i] = 255;
        res.alphaMode = 0;
    } else {
        res.alphaMode = classifyAlphaMode(res.rgba);
    }

    return res;
}
