#pragma once

#include "core/vfs.hpp"

#include <map>
#include <string>
#include <vector>

struct BspMapRefs {
    // material (lowercase) -> sorted list of stock map names (e.g. "mp_toujane")
    std::map<std::string, std::vector<std::string>> materialMaps;
    // xmodel id (lowercase) -> sorted list of stock map names
    std::map<std::string, std::vector<std::string>> modelMaps;
    // Stats
    size_t mapsScanned = 0;
    size_t mapsFailed = 0;
};

BspMapRefs scanBspMapRefs(const Vfs& vfs);
