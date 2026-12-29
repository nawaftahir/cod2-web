#pragma once

#include "core/vfs.hpp"

#include <array>
#include <cstdint>
#include <map>
#include <string>
#include <vector>

struct EfxElementRef {
    int selfSpanMs = 0;
    std::vector<std::string> childPaths;
};

struct EfxSummary {
    std::string path;   // e.g. "fx/explosions/grenadeexp_default.efx"
    std::string name;   // e.g. "explosions/grenadeexp_default"
    std::string source;
    int elCount = 0;
    uint32_t elMask = 0;
    std::array<int, 12> elTypeCounts{};
    int estDurationMs = 0;
    int treeDurationMs = 0;
    bool looping = false;
    int loopDelayMs = 0;
    std::vector<std::string> materials;   // lowercase material names
    std::vector<std::string> models;      // lowercase xmodel ids (without xmodel/)
    std::vector<std::string> children;    // normalized fx/... paths
    std::vector<std::string> childNames;  // effect IDs ("explosions/...")
    std::vector<std::string> parentNames; // parent effect IDs
    std::vector<std::string> maps;        // stock MP map names ("mp_toujane")
};

struct EfxScanResult {
    std::vector<EfxSummary> effects;
    // material (lowercase) -> sorted unique list of effect names ("explosions/...")
    std::map<std::string, std::vector<std::string>> materialEffects;
    // xmodel id (lowercase) -> sorted unique list of effect names
    std::map<std::string, std::vector<std::string>> modelEffects;
    // child effect path -> sorted unique list of parent effect paths
    std::map<std::string, std::vector<std::string>> parentEffects;
};

EfxScanResult scanEffects(const Vfs& vfs);
