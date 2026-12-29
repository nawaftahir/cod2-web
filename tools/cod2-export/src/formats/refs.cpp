#include "formats/refs.hpp"

#include <cstdint>
#include <set>

namespace {

uint16_t rd16(const std::vector<uint8_t>& d, size_t o) {
    return (o + 2 <= d.size()) ? static_cast<uint16_t>(d[o] | (d[o + 1] << 8)) : 0;
}

uint32_t rd32(const std::vector<uint8_t>& d, size_t o) {
    return (o + 4 <= d.size())
               ? (static_cast<uint32_t>(d[o]) |
                  (static_cast<uint32_t>(d[o + 1]) << 8) |
                  (static_cast<uint32_t>(d[o + 2]) << 16) |
                  (static_cast<uint32_t>(d[o + 3]) << 24))
               : 0xFFFFFFFFu;
}

std::string cstrAt(const std::vector<uint8_t>& d, uint32_t o) {
    std::string out;
    if (o >= d.size()) return out;
    for (size_t i = o; i < d.size() && d[i] != 0; ++i) out.push_back(static_cast<char>(d[i]));
    return out;
}

struct SeqReader {
    const std::vector<uint8_t>& d;
    size_t pos = 0;

    uint16_t u16() {
        if (pos + 2 > d.size()) {
            pos = d.size();
            return 0;
        }
        uint16_t v = static_cast<uint16_t>(d[pos] | (d[pos + 1] << 8));
        pos += 2;
        return v;
    }

    int32_t i32() {
        if (pos + 4 > d.size()) {
            pos = d.size();
            return 0;
        }
        uint32_t v = static_cast<uint32_t>(d[pos]) |
                     (static_cast<uint32_t>(d[pos + 1]) << 8) |
                     (static_cast<uint32_t>(d[pos + 2]) << 16) |
                     (static_cast<uint32_t>(d[pos + 3]) << 24);
        pos += 4;
        return static_cast<int32_t>(v);
    }

    void skip(size_t n) { pos = (n <= d.size() - pos) ? (pos + n) : d.size(); }

    std::string cstr() {
        std::string s;
        while (pos < d.size() && d[pos] != 0) s.push_back(static_cast<char>(d[pos++]));
        if (pos < d.size()) ++pos;
        return s;
    }
};

} // namespace

TextureReverseRefs scanAllReverseRefs(const Vfs& vfs,
                                      const EfxScanResult& efx,
                                      const BspMapRefs& bsp) {
    TextureReverseRefs refs;

    std::map<std::string, std::vector<std::string>> matToTex;
    std::map<std::string, std::set<std::pair<std::string, std::string>>> texToMats;
    std::map<std::string, std::set<std::string>> texToModels;
    std::map<std::string, std::set<std::string>> texToEffects;
    std::map<std::string, std::set<std::string>> texToMaps;

    // 1. Scan all binary materials/* (slots, semantics, stateBits0/1)
    for (const std::string& path : vfs.listPrefix("materials/")) {
        if (path.find('/', 10) != std::string::npos) continue;
        auto data = vfs.read(path);
        if (data.size() < 0x44) continue;

        uint32_t nameOff = rd32(data, 0x00);
        uint32_t stateBits0 = rd32(data, 0x2C);
        uint32_t stateBits1 = rd32(data, 0x30);
        uint16_t texCount = rd16(data, 0x34);
        uint32_t texTable = rd32(data, 0x3C);
        if (nameOff >= data.size() || texTable >= data.size() || texCount > 64) continue;

        std::string matName = cstrAt(data, nameOff);
        if (matName.empty()) matName = path.substr(10);
        std::string matKey = Vfs::normalize(matName);

        MaterialRenderInfo info;
        info.stateBits0 = stateBits0;
        info.stateBits1 = stateBits1;
        std::set<std::pair<std::string, std::string>> slotSet;

        for (uint16_t i = 0; i < texCount; ++i) {
            size_t rec = static_cast<size_t>(texTable) + static_cast<size_t>(i) * 12;
            if (rec + 12 > data.size()) break;
            uint8_t semantic = data[rec + 5];
            if (semantic == 5) continue; // procedural water_t setup, not an image string

            std::string slot = cstrAt(data, rd32(data, rec));
            std::string img = cstrAt(data, rd32(data, rec + 8));
            if (img.empty()) continue;

            std::string texKey = Vfs::normalize(img);
            std::string slotName = slot.empty() ? "map" : slot;

            texToMats[texKey].insert({matName, slotName});
            matToTex[matKey].push_back(texKey);
            slotSet.insert({slotName, texKey});

            // Record explicit binary material semantic + sampler slot semantics
            uint8_t& mask = refs.semantics[texKey];
            if (semantic == 3 || slotName == "normalMap") {
                mask |= kTexSemNormal;
                if (info.normalMap.empty()) info.normalMap = texKey;
            } else if (semantic == 4 || slotName == "specularMap") {
                mask |= kTexSemSpecular;
                if (info.specularMap.empty()) info.specularMap = texKey;
            } else if (slotName == "detailMap") {
                mask |= kTexSemDetail;
            } else if (slotName == "cubicEnvMap") {
                mask |= kTexSemCube;
            } else if (semantic == 2 || slotName == "colorMap") {
                mask |= kTexSemColor;
                if (info.colorMap.empty()) info.colorMap = texKey;
            }
        }

        if (info.colorMap.empty() && !slotSet.empty()) {
            info.colorMap = slotSet.begin()->second;
        }
        info.slots.assign(slotSet.begin(), slotSet.end());
        refs.materialInfo[matKey] = std::move(info);

        // Link material -> effects (from EFX scan)
        auto eit = efx.materialEffects.find(matKey);
        if (eit != efx.materialEffects.end()) {
            auto tit = matToTex.find(matKey);
            if (tit != matToTex.end()) {
                for (const std::string& texKey : tit->second) {
                    for (const std::string& fxName : eit->second) {
                        texToEffects[texKey].insert(fxName);
                    }
                }
            }
        }

        // Link material -> stock MP maps (from BSP Lump 0 scan)
        auto bit = bsp.materialMaps.find(matKey);
        if (bit != bsp.materialMaps.end()) {
            auto tit = matToTex.find(matKey);
            if (tit != matToTex.end()) {
                for (const std::string& texKey : tit->second) {
                    for (const std::string& mapName : bit->second) {
                        texToMaps[texKey].insert(mapName);
                    }
                }
            }
        }
    }

    // 2. Scan xmodel/* headers -> link textures to referencing XModels
    for (const std::string& path : vfs.listPrefix("xmodel/")) {
        if (path.find('/', 7) != std::string::npos) continue;
        auto data = vfs.read(path);
        if (data.size() < 40) continue;

        SeqReader r{data, 0};
        if (r.u16() != 20) continue;
        r.skip(1 + 24);

        bool lodPresent[4] = {};
        for (int i = 0; i < 4; ++i) {
            r.skip(4);
            lodPresent[i] = !r.cstr().empty();
        }
        r.i32(); // collisionLod
        int32_t collSurfs = r.i32();
        if (collSurfs < 0 || collSurfs > 1024) continue;
        for (int32_t i = 0; i < collSurfs; ++i) {
            int32_t tris = r.i32();
            if (tris < 0 || tris > 100000) {
                r.pos = data.size();
                break;
            }
            r.skip(static_cast<size_t>(tris) * 48 + 24 + 12);
        }

        std::string modelName = path.substr(7);
        for (int i = 0; i < 4; ++i) {
            if (!lodPresent[i]) continue;
            uint16_t matCount = r.u16();
            if (matCount > 256) break;
            for (uint16_t m = 0; m < matCount; ++m) {
                std::string mat = Vfs::normalize(r.cstr());
                auto it = matToTex.find(mat);
                if (it == matToTex.end()) continue;
                for (const std::string& texKey : it->second) {
                    texToModels[texKey].insert(modelName);
                }
            }
        }
    }

    for (auto& [k, s] : texToMats) refs.materials[k].assign(s.begin(), s.end());
    for (auto& [k, s] : texToModels) refs.models[k].assign(s.begin(), s.end());
    for (auto& [k, s] : texToEffects) refs.effects[k].assign(s.begin(), s.end());
    for (auto& [k, s] : texToMaps) refs.maps[k].assign(s.begin(), s.end());
    return refs;
}
