#include "formats/bsp_refs.hpp"

#include <cctype>
#include <cstdint>
#include <cstring>
#include <set>

namespace {

constexpr uint32_t kBspLumpCount = 39;
constexpr uint32_t kLumpMaterials = 0;
constexpr uint32_t kLumpEntities = 37;

uint32_t rd32(const std::vector<uint8_t>& d, size_t off) {
    if (off + 4 > d.size()) return 0;
    return static_cast<uint32_t>(d[off]) |
           (static_cast<uint32_t>(d[off + 1]) << 8) |
           (static_cast<uint32_t>(d[off + 2]) << 16) |
           (static_cast<uint32_t>(d[off + 3]) << 24);
}

std::string stripMapPath(const std::string& vpath) {
    size_t slash = vpath.rfind('/');
    std::string base = (slash == std::string::npos) ? vpath : vpath.substr(slash + 1);
    if (base.size() > 7 && base.compare(base.size() - 7, 7, ".d3dbsp") == 0) {
        base.resize(base.size() - 7);
    }
    return base;
}

void parseEntityModels(const uint8_t* ptr, size_t len, std::set<std::string>& modelsOut) {
    size_t i = 0;
    auto skipWs = [&]() {
        while (i < len && std::isspace(ptr[i])) ++i;
    };
    auto readQuoted = [&](std::string& out) -> bool {
        skipWs();
        if (i >= len || ptr[i] != '"') return false;
        ++i;
        out.clear();
        while (i < len && ptr[i] != '"') {
            out.push_back(static_cast<char>(ptr[i++]));
        }
        if (i < len && ptr[i] == '"') ++i;
        return true;
    };

    while (i < len) {
        skipWs();
        if (i >= len) break;
        if (ptr[i] != '{') {
            ++i;
            continue;
        }
        ++i;

        std::string key;
        std::string val;
        std::string modelVal;
        while (i < len) {
            skipWs();
            if (i >= len) break;
            if (ptr[i] == '}') {
                ++i;
                break;
            }
            if (!readQuoted(key)) {
                ++i;
                continue;
            }
            if (!readQuoted(val)) break;
            std::string klow = Vfs::normalize(key);
            if (klow == "model" && !val.empty() && val[0] != '*') {
                modelVal = Vfs::normalize(val);
                if (modelVal.rfind("xmodel/", 0) == 0) modelVal = modelVal.substr(7);
            }
        }
        if (!modelVal.empty()) {
            modelsOut.insert(modelVal);
        }
    }
}

} // namespace

BspMapRefs scanBspMapRefs(const Vfs& vfs) {
    BspMapRefs out;
    std::map<std::string, std::set<std::string>> matSets;
    std::map<std::string, std::set<std::string>> modelSets;

    for (const std::string& path : vfs.listPrefix("maps/mp/")) {
        if (path.size() <= 7 || path.compare(path.size() - 7, 7, ".d3dbsp") != 0) continue;
        auto data = vfs.read(path);
        // Header: 4B magic "IBSP" + 4B version (4) + 39 * 8B lump entries = 320 bytes
        if (data.size() < 8 + kBspLumpCount * 8 || std::memcmp(data.data(), "IBSP", 4) != 0) {
            ++out.mapsFailed;
            continue;
        }
        uint32_t version = rd32(data, 4);
        if (version != 4) {
            ++out.mapsFailed;
            continue;
        }

        std::string mapName = stripMapPath(path);
        ++out.mapsScanned;

        // Lump 0: Materials (72-byte records: 64-byte fixed name + 4B surfaceFlags + 4B contentFlags)
        uint32_t matLen = rd32(data, 8 + kLumpMaterials * 8);
        uint32_t matOff = rd32(data, 8 + kLumpMaterials * 8 + 4);
        if (static_cast<size_t>(matOff) + static_cast<size_t>(matLen) <= data.size()) {
            size_t count = matLen / 72;
            for (size_t i = 0; i < count; ++i) {
                const uint8_t* rec = data.data() + matOff + i * 72;
                size_t nameLen = 0;
                while (nameLen < 64 && rec[nameLen] != 0) ++nameLen;
                if (nameLen == 0) continue;
                std::string matName = Vfs::normalize(
                    std::string(reinterpret_cast<const char*>(rec), nameLen));
                matSets[matName].insert(mapName);
            }
        }

        // Lump 37: Entities (key/value text block; extract non-brush "model" references)
        uint32_t entLen = rd32(data, 8 + kLumpEntities * 8);
        uint32_t entOff = rd32(data, 8 + kLumpEntities * 8 + 4);
        if (entLen > 0 && static_cast<size_t>(entOff) + static_cast<size_t>(entLen) <= data.size()) {
            std::set<std::string> mapModels;
            parseEntityModels(data.data() + entOff, entLen, mapModels);
            for (const auto& m : mapModels) {
                modelSets[m].insert(mapName);
            }
        }
    }

    for (auto& [mat, maps] : matSets) {
        out.materialMaps[mat].assign(maps.begin(), maps.end());
    }
    for (auto& [model, maps] : modelSets) {
        out.modelMaps[model].assign(maps.begin(), maps.end());
    }
    return out;
}
