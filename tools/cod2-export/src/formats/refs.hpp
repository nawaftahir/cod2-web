#pragma once

#include "core/vfs.hpp"
#include "formats/bsp_refs.hpp"
#include "formats/efx_scan.hpp"

#include <cstdint>
#include <map>
#include <string>
#include <utility>
#include <vector>

constexpr uint8_t kTexSemColor = 1u << 0;
constexpr uint8_t kTexSemNormal = 1u << 1;
constexpr uint8_t kTexSemSpecular = 1u << 2;
constexpr uint8_t kTexSemDetail = 1u << 3;
constexpr uint8_t kTexSemCube = 1u << 4;

struct MaterialRenderInfo {
    std::string colorMap;
    std::string normalMap;
    std::string specularMap;
    uint32_t stateBits0 = 0;
    uint32_t stateBits1 = 0;
    std::vector<std::pair<std::string, std::string>> slots; // (slotName, texId)
};

struct TextureReverseRefs {
    // texture id (lowercase) -> sorted unique list of (materialName, slotName)
    std::map<std::string, std::vector<std::pair<std::string, std::string>>> materials;
    // texture id (lowercase) -> bitmask of kTexSem* seen in binary materials
    std::map<std::string, uint8_t> semantics;
    // texture id (lowercase) -> sorted unique list of xmodel names
    std::map<std::string, std::vector<std::string>> models;
    // texture id (lowercase) -> sorted unique list of effect names ("explosions/...")
    std::map<std::string, std::vector<std::string>> effects;
    // texture id (lowercase) -> sorted unique list of stock MP map names ("mp_toujane")
    std::map<std::string, std::vector<std::string>> maps;
    // materialName (lowercase) -> full material render info (reused by models exporter)
    std::map<std::string, MaterialRenderInfo> materialInfo;
};

TextureReverseRefs scanAllReverseRefs(const Vfs& vfs,
                                      const EfxScanResult& efx,
                                      const BspMapRefs& bsp);
