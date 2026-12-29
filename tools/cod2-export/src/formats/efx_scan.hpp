#pragma once

#include "core/vfs.hpp"

#include <cstdint>
#include <map>
#include <string>
#include <vector>

struct EfxSummary {
    std::string path;   // e.g. "fx/explosions/grenadeexp_default.efx"
    std::string name;   // e.g. "explosions/grenadeexp_default"
    std::string source;
    int elCount = 0;
    uint32_t elMask = 0;
    int estDurationMs = 0;
    std::vector<std::string> materials; // lowercase material names
    std::vector<std::string> models;    // lowercase xmodel ids (without xmodel/)
    std::vector<std::string> children;  // normalized fx/... paths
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
