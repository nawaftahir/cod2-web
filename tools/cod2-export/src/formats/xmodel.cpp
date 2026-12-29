#include "formats/xmodel.hpp"

#include <cmath>
#include <cstring>

namespace {

struct Reader {
    const std::vector<uint8_t>& d;
    size_t pos = 0;
    bool err = false;

    bool avail(size_t n) const { return !err && pos <= d.size() && n <= d.size() - pos; }

    uint8_t u8() {
        if (!avail(1)) {
            err = true;
            return 0;
        }
        return d[pos++];
    }

    uint16_t u16() {
        if (!avail(2)) {
            err = true;
            return 0;
        }
        uint16_t v = static_cast<uint16_t>(d[pos] | (d[pos + 1] << 8));
        pos += 2;
        return v;
    }

    int16_t i16() { return static_cast<int16_t>(u16()); }

    int32_t i32() {
        if (!avail(4)) {
            err = true;
            return 0;
        }
        uint32_t v = static_cast<uint32_t>(d[pos]) |
                     (static_cast<uint32_t>(d[pos + 1]) << 8) |
                     (static_cast<uint32_t>(d[pos + 2]) << 16) |
                     (static_cast<uint32_t>(d[pos + 3]) << 24);
        pos += 4;
        return static_cast<int32_t>(v);
    }

    float f32() {
        int32_t bits = i32();
        float f = 0.0f;
        std::memcpy(&f, &bits, 4);
        return f;
    }

    std::array<float, 3> vec3() {
        float x = f32();
        float y = f32();
        float z = f32();
        return {x, y, z};
    }

    void skip(size_t n) {
        if (!avail(n)) {
            err = true;
            pos = d.size();
            return;
        }
        pos += n;
    }

    std::string cstr() {
        std::string s;
        while (pos < d.size() && d[pos] != 0) s.push_back(static_cast<char>(d[pos++]));
        if (pos < d.size()) ++pos;
        else err = true;
        return s;
    }
};

struct BoneWorld {
    std::array<float, 3> pos = {0, 0, 0};
    std::array<float, 4> quat = {0, 0, 0, 1};
};

std::array<float, 4> quatFromShorts(int16_t x, int16_t y, int16_t z) {
    double dx = x, dy = y, dz = z;
    double w2 = 1073676289.0 - (dx * dx + dy * dy + dz * dz); // 0x3fff0001
    double w = w2 > 0.0 ? std::floor(std::sqrt(w2) + 0.5) : 0.0;
    return {
        static_cast<float>(dx / 32767.0),
        static_cast<float>(dy / 32767.0),
        static_cast<float>(dz / 32767.0),
        static_cast<float>(w / 32767.0),
    };
}

std::array<float, 4> quatMul(const std::array<float, 4>& a, const std::array<float, 4>& b) {
    return {
        a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
        a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
        a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
        a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
    };
}

std::array<float, 3> quatRotate(const std::array<float, 4>& q, const std::array<float, 3>& v) {
    float qx = q[0], qy = q[1], qz = q[2], qw = q[3];
    float tx = 2.0f * (qy * v[2] - qz * v[1]);
    float ty = 2.0f * (qz * v[0] - qx * v[2]);
    float tz = 2.0f * (qx * v[1] - qy * v[0]);
    return {
        v[0] + qw * tx + (qy * tz - qz * ty),
        v[1] + qw * ty + (qz * tx - qx * tz),
        v[2] + qw * tz + (qx * ty - qy * tx),
    };
}

std::vector<BoneWorld> computeBindPose(const std::vector<XBoneDef>& bones) {
    std::vector<BoneWorld> world;
    world.reserve(bones.size());
    for (const auto& b : bones) {
        if (b.parent < 0 || b.parent >= static_cast<int>(world.size())) {
            world.push_back({b.pos, b.quat});
        } else {
            const auto& p = world[static_cast<size_t>(b.parent)];
            auto rotOffset = quatRotate(p.quat, b.pos);
            world.push_back({
                {p.pos[0] + rotOffset[0], p.pos[1] + rotOffset[1], p.pos[2] + rotOffset[2]},
                quatMul(p.quat, b.quat),
            });
        }
    }
    if (world.empty()) {
        world.push_back({{0, 0, 0}, {0, 0, 0, 1}});
    }
    return world;
}

} // namespace

XModelDef parseXModel(const std::vector<uint8_t>& bytes) {
    XModelDef out;
    if (bytes.size() < 40) {
        out.errorReason = "too_small";
        return out;
    }
    Reader r{bytes};
    if (r.u16() != 20) {
        out.errorReason = "unsupported_version";
        return out;
    }

    out.flags = r.u8();
    out.mins = r.vec3();
    out.maxs = r.vec3();

    struct Slot {
        float dist;
        std::string name;
    };
    Slot slots[4];
    for (int i = 0; i < 4; ++i) {
        slots[i].dist = r.f32();
        slots[i].name = r.cstr();
    }
    out.collisionLod = r.i32();
    out.collSurfCount = r.i32();
    if (r.err || out.collSurfCount < 0 || out.collSurfCount > 4096) {
        out.errorReason = "invalid_collision_header";
        return out;
    }

    for (int32_t i = 0; i < out.collSurfCount; ++i) {
        int32_t tris = r.i32();
        if (r.err || tris < 0 || tris > 200000) {
            out.errorReason = "invalid_collision_surf";
            return out;
        }
        r.skip(static_cast<size_t>(tris) * 48 + 24 + 12);
    }

    for (int i = 0; i < 4; ++i) {
        if (slots[i].name.empty()) continue;
        uint16_t matCount = r.u16();
        if (r.err || matCount > 512) {
            out.errorReason = "invalid_material_list";
            return out;
        }
        XModelLodDef lod;
        lod.distance = slots[i].dist;
        lod.name = slots[i].name;
        lod.materials.reserve(matCount);
        for (uint16_t m = 0; m < matCount; ++m) {
            lod.materials.push_back(r.cstr());
        }
        out.lods.push_back(std::move(lod));
    }

    if (r.err) {
        out.errorReason = "truncated_xmodel";
        return out;
    }
    if (out.lods.empty()) {
        out.errorReason = "no_lods";
        return out;
    }
    out.ok = true;
    return out;
}

std::vector<XBoneDef> parseXModelParts(const std::vector<uint8_t>& bytes) {
    std::vector<XBoneDef> bones;
    if (bytes.size() < 6) return bones;
    Reader r{bytes};
    if (r.u16() != 20) return bones;

    uint16_t relative = r.u16();
    uint16_t absolute = r.u16();
    size_t total = static_cast<size_t>(relative) + static_cast<size_t>(absolute);
    if (total > 1024) return bones;
    bones.reserve(total);

    for (uint16_t i = 0; i < absolute; ++i) {
        bones.push_back({"", -1, {0, 0, 0}, {0, 0, 0, 1}});
    }
    for (uint16_t i = 0; i < relative; ++i) {
        int parent = static_cast<int>(r.u8());
        auto pos = r.vec3();
        int16_t qx = r.i16();
        int16_t qy = r.i16();
        int16_t qz = r.i16();
        bones.push_back({"", parent, pos, quatFromShorts(qx, qy, qz)});
    }
    for (auto& b : bones) {
        b.name = r.cstr();
    }
    if (r.err) bones.clear();
    return bones;
}

std::vector<XSurfaceMesh> parseXModelSurfsBindPose(const std::vector<uint8_t>& bytes,
                                                   const std::vector<XBoneDef>& bones) {
    std::vector<XSurfaceMesh> surfaces;
    if (bytes.size() < 4) return surfaces;
    Reader r{bytes};
    if (r.u16() != 20) return surfaces;
    uint16_t count = r.u16();
    if (r.err || count > 512) return surfaces;

    auto pose = computeBindPose(bones);
    auto getBone = [&](int idx) -> const BoneWorld& {
        if (idx >= 0 && static_cast<size_t>(idx) < pose.size()) return pose[static_cast<size_t>(idx)];
        return pose[0];
    };

    surfaces.reserve(count);
    for (uint16_t s = 0; s < count; ++s) {
        r.u8(); // tile mode
        uint16_t vcount = r.u16();
        uint16_t tcount = r.u16();
        int16_t bone = r.i16();
        bool skinned = (bone == -1);
        if (skinned) r.u16(); // total extra weights
        if (r.err) return {};

        XSurfaceMesh mesh;
        mesh.bone = bone;
        mesh.skinned = skinned;
        mesh.verts.resize(vcount);

        for (uint16_t v = 0; v < vcount; ++v) {
            auto nrm = r.vec3();
            uint8_t cb = r.u8();
            uint8_t cg = r.u8();
            uint8_t cr = r.u8();
            uint8_t ca = r.u8();
            float u = r.f32();
            float tv = r.f32();
            r.skip(24); // binormal (12) + tangent (12)

            std::array<float, 3> worldPos = {0, 0, 0};
            std::array<float, 3> wn = {0, 0, 0};

            if (skinned) {
                uint8_t extra = r.u8();
                int firstBone = static_cast<int>(r.u16());
                auto p0 = r.vec3();
                float w0 = 1.0f;

                struct Inf {
                    int b;
                    std::array<float, 3> p;
                    float w;
                };
                std::vector<Inf> infs;
                infs.reserve(1 + extra);
                infs.push_back({firstBone, p0, 1.0f});
                if (extra > 0) {
                    r.u8(); // padding/count byte
                    for (uint8_t k = 0; k < extra; ++k) {
                        int bi = static_cast<int>(r.u16());
                        auto pk = r.vec3();
                        float wk = static_cast<float>(r.u16()) / 65536.0f;
                        infs.push_back({bi, pk, wk});
                        w0 -= wk;
                    }
                    infs[0].w = w0;
                }
                // Weighted multi-bone skinning for both position and normal
                for (const auto& inf : infs) {
                    const auto& bw = getBone(inf.b);
                    auto rp = quatRotate(bw.quat, inf.p);
                    worldPos[0] += (rp[0] + bw.pos[0]) * inf.w;
                    worldPos[1] += (rp[1] + bw.pos[1]) * inf.w;
                    worldPos[2] += (rp[2] + bw.pos[2]) * inf.w;

                    auto rn = quatRotate(bw.quat, nrm);
                    wn[0] += rn[0] * inf.w;
                    wn[1] += rn[1] * inf.w;
                    wn[2] += rn[2] * inf.w;
                }
            } else {
                auto p0 = r.vec3();
                const auto& bw = getBone(bone);
                auto rp = quatRotate(bw.quat, p0);
                worldPos = {rp[0] + bw.pos[0], rp[1] + bw.pos[1], rp[2] + bw.pos[2]};
                wn = quatRotate(bw.quat, nrm);
            }

            float nl = std::sqrt(wn[0] * wn[0] + wn[1] * wn[1] + wn[2] * wn[2]);
            if (nl > 1e-6f) {
                wn[0] /= nl;
                wn[1] /= nl;
                wn[2] /= nl;
            } else {
                wn = {0.0f, 0.0f, 1.0f};
            }

            mesh.verts[v] = {
                worldPos[0], worldPos[1], worldPos[2],
                wn[0],       wn[1],       wn[2],
                u,           tv,
                cr,          cg,          cb,          ca,
            };
        }

        mesh.indices.resize(static_cast<size_t>(tcount) * 3);
        for (size_t i = 0; i < mesh.indices.size(); ++i) {
            mesh.indices[i] = r.u16();
        }
        if (r.err) return {};
        surfaces.push_back(std::move(mesh));
    }
    return surfaces;
}

XAnimHeader parseXAnimHeader(const std::vector<uint8_t>& bytes) {
    XAnimHeader out;
    if (bytes.size() < 9) return out;
    Reader r{bytes};
    if (r.u16() != 14) return out;

    uint16_t frames = r.u16();
    uint16_t boneCount = r.u16();
    uint8_t flags = r.u8();
    uint16_t framerate = r.u16();

    out.looping = (flags & 1) != 0;
    out.delta = (flags & 2) != 0;
    out.frameCount = out.looping ? static_cast<uint16_t>(frames + 1) : frames;
    out.framerate = framerate ? framerate : 30;
    bool smallIndices = out.frameCount <= 0x100;

    auto skipKeys = [&](size_t valueStride) {
        uint16_t count = r.u16();
        if (count == 0 || r.err) return;
        if (count > 1 && out.frameCount > count) {
            r.skip(static_cast<size_t>(count) * (smallIndices ? 1 : 2));
        }
        r.skip(static_cast<size_t>(count) * valueStride);
    };

    if (out.delta) {
        skipKeys(2);  // simple quat z (i16)
        skipKeys(12); // vec3 (3 * f32)
    }

    if (boneCount > 0 && boneCount <= 512) {
        size_t bitBytes = ((static_cast<size_t>(boneCount) - 1) >> 3) + 1;
        r.skip(bitBytes); // negateBits
        std::vector<uint8_t> simpleBits;
        if (r.pos + bitBytes <= bytes.size()) {
            simpleBits.assign(bytes.begin() + static_cast<std::ptrdiff_t>(r.pos),
                              bytes.begin() + static_cast<std::ptrdiff_t>(r.pos + bitBytes));
        }
        r.skip(bitBytes); // simpleBits
        out.bones.reserve(boneCount);
        for (uint16_t i = 0; i < boneCount; ++i) {
            out.bones.push_back(r.cstr());
        }
        if (!r.err && simpleBits.size() == bitBytes) {
            for (uint16_t i = 0; i < boneCount; ++i) {
                bool simple = ((simpleBits[i >> 3] >> (i & 7)) & 1) != 0;
                skipKeys(simple ? 2 : 6); // quat keys (simple z i16, or 3 * i16)
                skipKeys(12);             // vec3 keys (3 * f32)
            }
        }
    }

    if (!r.err && r.pos < bytes.size()) {
        uint8_t noteCount = r.u8();
        out.notes.reserve(noteCount);
        for (uint8_t i = 0; i < noteCount && !r.err; ++i) {
            XAnimNoteDef n;
            n.name = r.cstr();
            n.frame = r.u16();
            if (!r.err && !n.name.empty()) {
                out.notes.push_back(std::move(n));
            }
        }
    }

    out.ok = !r.err;
    return out;
}
