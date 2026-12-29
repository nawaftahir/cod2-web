#pragma once

#include "core/vfs.hpp"
#include "formats/refs.hpp"
#include "formats/xmodel.hpp"

#include <cstdint>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <unordered_map>
#include <vector>

struct CachedTex {
    int w = 0;
    int h = 0;
    std::vector<uint8_t> rgba;
};

class ModelTextureCache {
public:
    explicit ModelTextureCache(const Vfs& vfs) : vfs_(vfs) {}
    std::shared_ptr<const CachedTex> get(const std::string& texId);

private:
    const Vfs& vfs_;
    std::mutex mu_;
    std::unordered_map<std::string, std::shared_ptr<const CachedTex>> cache_;
};

// Material-aware 2x-SSAA software rasterizer producing transparent-background 4:3 RGBA8 previews.
// Respects binary CoD2 MaterialState (alphaTest, cullFace, blendOp, depthWrite).
std::vector<uint8_t> renderModelThumbnail(
    const std::vector<XSurfaceMesh>& surfaces,
    const std::vector<std::string>& materialNames,
    const std::map<std::string, MaterialRenderInfo>& materialInfo,
    ModelTextureCache& texCache,
    int outW,
    int outH);
