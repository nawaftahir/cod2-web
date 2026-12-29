#include "render/soft_raster.hpp"
#include "formats/iwi.hpp"

#include <algorithm>
#include <cmath>
#include <limits>

namespace {

struct Vec3 {
    float x = 0, y = 0, z = 0;
};

inline Vec3 operator+(Vec3 a, Vec3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
inline Vec3 operator-(Vec3 a, Vec3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
inline Vec3 operator*(Vec3 a, float s) { return {a.x * s, a.y * s, a.z * s}; }
inline float dot(Vec3 a, Vec3 b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
inline Vec3 cross(Vec3 a, Vec3 b) {
    return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x};
}
inline Vec3 normalize(Vec3 v) {
    float l = std::sqrt(dot(v, v));
    return l > 1e-6f ? Vec3{v.x / l, v.y / l, v.z / l} : Vec3{0, 0, 1};
}

inline uint8_t clampU8(float v) {
    if (v <= 0.0f) return 0;
    if (v >= 255.0f) return 255;
    return static_cast<uint8_t>(v + 0.5f);
}

inline float fracPos(float v) {
    float f = v - std::floor(v);
    return f < 0.0f ? f + 1.0f : f;
}

void sampleTexBilinear(const CachedTex& tex,
                       float u,
                       float v,
                       float& r,
                       float& g,
                       float& b,
                       float& a) {
    float fu = fracPos(u) * static_cast<float>(tex.w) - 0.5f;
    float fv = fracPos(v) * static_cast<float>(tex.h) - 0.5f;
    int x0 = static_cast<int>(std::floor(fu));
    int y0 = static_cast<int>(std::floor(fv));
    float tx = fu - static_cast<float>(x0);
    float ty = fv - static_cast<float>(y0);

    int wx0 = ((x0 % tex.w) + tex.w) % tex.w;
    int wx1 = (wx0 + 1) % tex.w;
    int wy0 = ((y0 % tex.h) + tex.h) % tex.h;
    int wy1 = (wy0 + 1) % tex.h;

    const uint8_t* p00 = &tex.rgba[(static_cast<size_t>(wy0) * static_cast<size_t>(tex.w) + wx0) * 4];
    const uint8_t* p10 = &tex.rgba[(static_cast<size_t>(wy0) * static_cast<size_t>(tex.w) + wx1) * 4];
    const uint8_t* p01 = &tex.rgba[(static_cast<size_t>(wy1) * static_cast<size_t>(tex.w) + wx0) * 4];
    const uint8_t* p11 = &tex.rgba[(static_cast<size_t>(wy1) * static_cast<size_t>(tex.w) + wx1) * 4];

    float w00 = (1.0f - tx) * (1.0f - ty);
    float w10 = tx * (1.0f - ty);
    float w01 = (1.0f - tx) * ty;
    float w11 = tx * ty;

    r = (p00[0] * w00 + p10[0] * w10 + p01[0] * w01 + p11[0] * w11) / 255.0f;
    g = (p00[1] * w00 + p10[1] * w10 + p01[1] * w01 + p11[1] * w11) / 255.0f;
    b = (p00[2] * w00 + p10[2] * w10 + p01[2] * w01 + p11[2] * w11) / 255.0f;
    a = (p00[3] * w00 + p10[3] * w10 + p01[3] * w01 + p11[3] * w11) / 255.0f;
}

std::shared_ptr<CachedTex> downscaleTex(const IwiDecoded& img, int maxEdge) {
    auto out = std::make_shared<CachedTex>();
    if (img.outWidth <= maxEdge && img.outHeight <= maxEdge) {
        out->w = img.outWidth;
        out->h = img.outHeight;
        out->rgba = img.rgba;
        return out;
    }
    float scale = static_cast<float>(maxEdge) / static_cast<float>(std::max(img.outWidth, img.outHeight));
    int dw = std::max(1, static_cast<int>(std::round(img.outWidth * scale)));
    int dh = std::max(1, static_cast<int>(std::round(img.outHeight * scale)));
    out->w = dw;
    out->h = dh;
    out->rgba.resize(static_cast<size_t>(dw) * static_cast<size_t>(dh) * 4);

    float sx = static_cast<float>(img.outWidth) / dw;
    float sy = static_cast<float>(img.outHeight) / dh;
    for (int y = 0; y < dh; ++y) {
        int y0 = static_cast<int>(y * sy);
        int y1 = std::min(img.outHeight, std::max(y0 + 1, static_cast<int>((y + 1) * sy)));
        for (int x = 0; x < dw; ++x) {
            int x0 = static_cast<int>(x * sx);
            int x1 = std::min(img.outWidth, std::max(x0 + 1, static_cast<int>((x + 1) * sx)));
            float sr = 0, sg = 0, sb = 0, sa = 0;
            int cnt = 0;
            for (int py = y0; py < y1; ++py) {
                for (int px = x0; px < x1; ++px) {
                    const uint8_t* p =
                        &img.rgba[(static_cast<size_t>(py) * static_cast<size_t>(img.outWidth) + px) * 4];
                    sr += p[0];
                    sg += p[1];
                    sb += p[2];
                    sa += p[3];
                    ++cnt;
                }
            }
            float inv = cnt > 0 ? 1.0f / cnt : 0.0f;
            uint8_t* d = &out->rgba[(static_cast<size_t>(y) * static_cast<size_t>(dw) + x) * 4];
            d[0] = clampU8(sr * inv);
            d[1] = clampU8(sg * inv);
            d[2] = clampU8(sb * inv);
            d[3] = clampU8(sa * inv);
        }
    }
    return out;
}

struct DecodedMatState {
    uint32_t srcBlend = 2; // One
    uint32_t dstBlend = 1; // Zero
    uint32_t blendOp = 0;  // Disable
    uint32_t alphaTest = 1; // Always
    uint32_t cullFace = 2;  // Back
    bool depthWrite = true;
};

DecodedMatState decodeState(uint32_t bits0, uint32_t bits1) {
    DecodedMatState s;
    s.srcBlend = bits0 & 0xfu;
    s.dstBlend = (bits0 >> 4) & 0xfu;
    s.blendOp = (bits0 >> 8) & 0x7u;
    s.alphaTest = (bits0 >> 11) & 0x7u;
    s.cullFace = (bits0 >> 14) & 0x3u;
    s.depthWrite = (bits1 & 0x1u) != 0;
    return s;
}

} // namespace

std::shared_ptr<const CachedTex> ModelTextureCache::get(const std::string& texId) {
    if (texId.empty()) return nullptr;
    {
        std::lock_guard<std::mutex> lk(mu_);
        auto it = cache_.find(texId);
        if (it != cache_.end()) return it->second;
    }

    std::shared_ptr<const CachedTex> decoded;
    auto raw = vfs_.read("images/" + texId + ".iwi");
    if (!raw.empty()) {
        bool gggr = texId.find("-gggr") != std::string::npos;
        IwiDecoded img = decodeIwi(raw, gggr, false);
        if (img.ok() && img.faces == 1) {
            decoded = downscaleTex(img, 256);
        }
    }

    std::lock_guard<std::mutex> lk(mu_);
    auto [it, inserted] = cache_.emplace(texId, decoded);
    return it->second;
}

std::vector<uint8_t> renderModelThumbnail(
    const std::vector<XSurfaceMesh>& surfaces,
    const std::vector<std::string>& materialNames,
    const std::map<std::string, MaterialRenderInfo>& materialInfo,
    ModelTextureCache& texCache,
    int outW,
    int outH) {

    const int ss = 2;
    const int W = outW * ss;
    const int H = outH * ss;
    std::vector<uint8_t> fb(static_cast<size_t>(W) * static_cast<size_t>(H) * 4, 0);
    std::vector<float> zbuf(static_cast<size_t>(W) * static_cast<size_t>(H),
                            std::numeric_limits<float>::infinity());

    Vec3 bmin = {1e30f, 1e30f, 1e30f};
    Vec3 bmax = {-1e30f, -1e30f, -1e30f};
    size_t totalVerts = 0;
    for (const auto& s : surfaces) {
        for (const auto& v : s.verts) {
            bmin.x = std::min(bmin.x, v.px);
            bmin.y = std::min(bmin.y, v.py);
            bmin.z = std::min(bmin.z, v.pz);
            bmax.x = std::max(bmax.x, v.px);
            bmax.y = std::max(bmax.y, v.py);
            bmax.z = std::max(bmax.z, v.pz);
            ++totalVerts;
        }
    }
    if (totalVerts == 0) {
        return std::vector<uint8_t>(static_cast<size_t>(outW) * static_cast<size_t>(outH) * 4, 0);
    }

    Vec3 center = (bmin + bmax) * 0.5f;
    Vec3 extent = bmax - bmin;
    float radius = 0.0f;
    for (const auto& s : surfaces) {
        for (const auto& v : s.verts) {
            Vec3 d = {v.px - center.x, v.py - center.y, v.pz - center.z};
            radius = std::max(radius, std::sqrt(dot(d, d)));
        }
    }
    if (radius < 1e-3f) radius = 1.0f;

    float azDeg = -38.0f;
    float elDeg = 18.0f;
    if (extent.x > extent.y * 2.0f && extent.x > extent.z * 1.4f) {
        azDeg = -64.0f;
        elDeg = 14.0f;
    } else if (extent.y > extent.x * 2.0f && extent.y > extent.z * 1.4f) {
        azDeg = -26.0f;
        elDeg = 14.0f;
    }
    constexpr float kDegToRad = 3.14159265358979323846f / 180.0f;
    float az = azDeg * kDegToRad;
    float el = elDeg * kDegToRad;
    Vec3 viewDir = normalize({std::cos(el) * std::cos(az), std::cos(el) * std::sin(az), std::sin(el)});

    Vec3 worldUp = {0, 0, 1};
    Vec3 forward = viewDir * -1.0f;
    Vec3 right = normalize(cross(forward, worldUp));
    Vec3 up = normalize(cross(right, forward));

    const float fovDeg = 35.0f;
    const float tanHalfFovY = std::tan(fovDeg * 0.5f * kDegToRad);
    const float aspect = static_cast<float>(W) / static_cast<float>(H);
    const float tanHalfFovX = tanHalfFovY * aspect;
    const float focal = (0.5f * static_cast<float>(H)) / tanHalfFovY;

    float maxProjX = 1e-4f, maxProjY = 1e-4f, maxDepthOffset = 0.0f;
    for (const auto& s : surfaces) {
        for (const auto& v : s.verts) {
            Vec3 rel = {v.px - center.x, v.py - center.y, v.pz - center.z};
            maxProjX = std::max(maxProjX, std::fabs(dot(rel, right)));
            maxProjY = std::max(maxProjY, std::fabs(dot(rel, up)));
            maxDepthOffset = std::max(maxDepthOffset, dot(rel, viewDir));
        }
    }
    float distFitX = maxProjX / (tanHalfFovX * 0.82f);
    float distFitY = maxProjY / (tanHalfFovY * 0.82f);
    float dist = std::max({distFitX, distFitY, radius * 1.25f}) + maxDepthOffset * 0.60f;
    Vec3 eye = center + viewDir * dist;

    Vec3 keyDir = normalize(viewDir * 0.55f + right * 0.58f + up * 0.60f);
    Vec3 fillDir = normalize(viewDir * 0.30f - right * 0.78f + up * 0.55f);
    Vec3 rimDir = normalize(viewDir * -0.75f + up * 0.66f);
    Vec3 halfVec = normalize(keyDir + viewDir);

    struct ScreenVert {
        float sx, sy, invZ;
        float uOverZ, vOverZ;
        Vec3 nOverZ;
        float cr, cg, cb, ca;
    };

    struct PreparedSurf {
        size_t si = 0;
        std::shared_ptr<const CachedTex> tex;
        DecodedMatState state;
        bool hasSpec = false;
        bool translucent = false;
    };

    std::vector<PreparedSurf> prepared;
    prepared.reserve(surfaces.size());
    for (size_t si = 0; si < surfaces.size(); ++si) {
        if (surfaces[si].verts.empty() || surfaces[si].indices.size() < 3) continue;
        PreparedSurf ps;
        ps.si = si;
        if (si < materialNames.size()) {
            std::string mk = Vfs::normalize(materialNames[si]);
            auto it = materialInfo.find(mk);
            if (it != materialInfo.end()) {
                ps.state = decodeState(it->second.stateBits0, it->second.stateBits1);
                ps.hasSpec = !it->second.specularMap.empty();
                if (!it->second.colorMap.empty()) {
                    ps.tex = texCache.get(it->second.colorMap);
                }
            }
        }
        ps.translucent = (ps.state.blendOp != 0);
        prepared.push_back(std::move(ps));
    }

    auto rasterSurface = [&](const PreparedSurf& ps) {
        const auto& surf = surfaces[ps.si];
        std::vector<ScreenVert> sv(surf.verts.size());
        std::vector<uint8_t> valid(surf.verts.size(), 0);
        for (size_t vi = 0; vi < surf.verts.size(); ++vi) {
            const auto& v = surf.verts[vi];
            Vec3 rel = {v.px - eye.x, v.py - eye.y, v.pz - eye.z};
            float cz = dot(rel, forward);
            if (cz <= 0.05f) continue;
            float invZ = 1.0f / cz;
            float cx = dot(rel, right);
            float cy = dot(rel, up);
            sv[vi] = {
                static_cast<float>(W) * 0.5f + cx * invZ * focal,
                static_cast<float>(H) * 0.5f - cy * invZ * focal,
                invZ,
                v.u * invZ,
                v.v * invZ,
                {v.nx * invZ, v.ny * invZ, v.nz * invZ},
                v.r / 255.0f,
                v.g / 255.0f,
                v.b / 255.0f,
                v.a / 255.0f,
            };
            valid[vi] = 1;
        }

        // Alpha cutout ONLY when material explicitly enables AlphaTest (2 = >0, 4 = <128, 6 = >=128)
        const uint32_t alphaTest = ps.state.alphaTest;
        const bool isAdditive = ps.translucent && ps.state.dstBlend == 2; // D3DBLEND_ONE
        const bool writeDepth = !ps.translucent || ps.state.depthWrite;

        for (size_t ti = 0; ti + 2 < surf.indices.size(); ti += 3) {
            uint16_t i0 = surf.indices[ti];
            uint16_t i1 = surf.indices[ti + 1];
            uint16_t i2 = surf.indices[ti + 2];
            if (i0 >= sv.size() || i1 >= sv.size() || i2 >= sv.size()) continue;
            if (!valid[i0] || !valid[i1] || !valid[i2]) continue;

            const ScreenVert& v0 = sv[i0];
            const ScreenVert& v1 = sv[i1];
            const ScreenVert& v2 = sv[i2];

            float area = (v1.sx - v0.sx) * (v2.sy - v0.sy) - (v2.sx - v0.sx) * (v1.sy - v0.sy);
            if (std::fabs(area) < 1e-4f) continue;

            // Respect material cullFace (CoD2 winding in screen Y-down coords: area > 0 is front-facing)
            if (ps.state.cullFace == 2 && area < 0.0f) continue; // CullFace::Back
            if (ps.state.cullFace == 3 && area > 0.0f) continue; // CullFace::Front

            float invArea = 1.0f / area;

            int minX = std::max(0, static_cast<int>(std::floor(std::min({v0.sx, v1.sx, v2.sx}))));
            int maxX = std::min(W - 1, static_cast<int>(std::ceil(std::max({v0.sx, v1.sx, v2.sx}))));
            int minY = std::max(0, static_cast<int>(std::floor(std::min({v0.sy, v1.sy, v2.sy}))));
            int maxY = std::min(H - 1, static_cast<int>(std::ceil(std::max({v0.sy, v1.sy, v2.sy}))));
            if (minX > maxX || minY > maxY) continue;

            for (int y = minY; y <= maxY; ++y) {
                float py = static_cast<float>(y) + 0.5f;
                for (int x = minX; x <= maxX; ++x) {
                    float px = static_cast<float>(x) + 0.5f;
                    float w0 = ((v1.sx - px) * (v2.sy - py) - (v2.sx - px) * (v1.sy - py)) * invArea;
                    float w1 = ((v2.sx - px) * (v0.sy - py) - (v0.sx - px) * (v2.sy - py)) * invArea;
                    float w2 = 1.0f - w0 - w1;
                    if (w0 < -1e-4f || w1 < -1e-4f || w2 < -1e-4f) continue;

                    float invZ = w0 * v0.invZ + w1 * v1.invZ + w2 * v2.invZ;
                    if (invZ <= 0.0f) continue;
                    float z = 1.0f / invZ;
                    size_t idx = static_cast<size_t>(y) * static_cast<size_t>(W) + static_cast<size_t>(x);
                    if (z >= zbuf[idx]) continue;

                    float r = 0.72f, g = 0.74f, b = 0.78f, a = 1.0f;
                    if (ps.tex) {
                        float u = (w0 * v0.uOverZ + w1 * v1.uOverZ + w2 * v2.uOverZ) * z;
                        float tv = (w0 * v0.vOverZ + w1 * v1.vOverZ + w2 * v2.vOverZ) * z;
                        sampleTexBilinear(*ps.tex, u, tv, r, g, b, a);
                    }

                    if (alphaTest == 6 && a < 0.5f) continue;  // GreaterEqual128
                    if (alphaTest == 2 && a <= 0.02f) continue; // Greater0
                    if (alphaTest == 4 && a >= 0.5f) continue; // Less128

                    float vAlpha = w0 * v0.ca + w1 * v1.ca + w2 * v2.ca;
                    r *= (w0 * v0.cr + w1 * v1.cr + w2 * v2.cr);
                    g *= (w0 * v0.cg + w1 * v1.cg + w2 * v2.cg);
                    b *= (w0 * v0.cb + w1 * v1.cb + w2 * v2.cb);

                    Vec3 n = normalize({
                        (w0 * v0.nOverZ.x + w1 * v1.nOverZ.x + w2 * v2.nOverZ.x) * z,
                        (w0 * v0.nOverZ.y + w1 * v1.nOverZ.y + w2 * v2.nOverZ.y) * z,
                        (w0 * v0.nOverZ.z + w1 * v1.nOverZ.z + w2 * v2.nOverZ.z) * z,
                    });
                    if (dot(n, viewDir) < 0.0f) n = n * -1.0f;

                    float ndKey = std::max(0.0f, dot(n, keyDir));
                    float ndFill = std::max(0.0f, dot(n, fillDir));
                    float ndRim = std::pow(1.0f - std::max(0.0f, dot(n, viewDir)), 2.5f) *
                                  std::max(0.0f, dot(n, rimDir) * 0.5f + 0.5f);
                    float spec = ps.hasSpec
                                     ? std::pow(std::max(0.0f, dot(n, halfVec)), 24.0f) * 0.24f
                                     : 0.0f;

                    float lr = 0.28f + ndKey * 0.88f + ndFill * 0.24f + ndRim * 0.20f;
                    float lg = 0.29f + ndKey * 0.84f + ndFill * 0.27f + ndRim * 0.22f;
                    float lb = 0.32f + ndKey * 0.78f + ndFill * 0.34f + ndRim * 0.26f;

                    float sr = std::min(1.0f, r * lr + spec);
                    float sg = std::min(1.0f, g * lg + spec);
                    float sb = std::min(1.0f, b * lb + spec);

                    uint8_t* dst = &fb[idx * 4];
                    if (!ps.translucent) {
                        zbuf[idx] = z;
                        dst[0] = clampU8(sr * 255.0f);
                        dst[1] = clampU8(sg * 255.0f);
                        dst[2] = clampU8(sb * 255.0f);
                        dst[3] = 255;
                    } else {
                        float sa = std::clamp(a * vAlpha, 0.0f, 1.0f);
                        if (sa <= 0.01f) continue;
                        if (writeDepth) zbuf[idx] = z;
                        float da = dst[3] / 255.0f;
                        if (isAdditive) {
                            dst[0] = clampU8(dst[0] + sr * sa * 255.0f);
                            dst[1] = clampU8(dst[1] + sg * sa * 255.0f);
                            dst[2] = clampU8(dst[2] + sb * sa * 255.0f);
                            dst[3] = clampU8(std::min(1.0f, da + sa) * 255.0f);
                        } else {
                            float outA = sa + da * (1.0f - sa);
                            if (outA > 1e-4f) {
                                float invOut = 1.0f / outA;
                                dst[0] = clampU8(((sr * sa) + (dst[0] / 255.0f) * da * (1.0f - sa)) *
                                                 invOut * 255.0f);
                                dst[1] = clampU8(((sg * sa) + (dst[1] / 255.0f) * da * (1.0f - sa)) *
                                                 invOut * 255.0f);
                                dst[2] = clampU8(((sb * sa) + (dst[2] / 255.0f) * da * (1.0f - sa)) *
                                                 invOut * 255.0f);
                                dst[3] = clampU8(outA * 255.0f);
                            }
                        }
                    }
                }
            }
        }
    };

    // Pass 1: Opaque and alpha-tested surfaces
    for (const auto& ps : prepared) {
        if (!ps.translucent) rasterSurface(ps);
    }
    // Pass 2: Translucent glass, decals, and blended overlays
    for (const auto& ps : prepared) {
        if (ps.translucent) rasterSurface(ps);
    }

    // 2x SSAA premultiplied alpha downsample
    std::vector<uint8_t> out(static_cast<size_t>(outW) * static_cast<size_t>(outH) * 4, 0);
    for (int y = 0; y < outH; ++y) {
        for (int x = 0; x < outW; ++x) {
            float sr = 0, sg = 0, sb = 0, sa = 0;
            for (int dy = 0; dy < ss; ++dy) {
                for (int dx = 0; dx < ss; ++dx) {
                    const uint8_t* p =
                        &fb[(static_cast<size_t>(y * ss + dy) * static_cast<size_t>(W) +
                             static_cast<size_t>(x * ss + dx)) *
                            4];
                    float af = p[3] / 255.0f;
                    sr += p[0] * af;
                    sg += p[1] * af;
                    sb += p[2] * af;
                    sa += af;
                }
            }
            uint8_t* d = &out[(static_cast<size_t>(y) * static_cast<size_t>(outW) + x) * 4];
            if (sa > 1e-4f) {
                d[0] = clampU8(sr / sa);
                d[1] = clampU8(sg / sa);
                d[2] = clampU8(sb / sa);
                d[3] = clampU8((sa / static_cast<float>(ss * ss)) * 255.0f);
            }
        }
    }
    return out;
}
