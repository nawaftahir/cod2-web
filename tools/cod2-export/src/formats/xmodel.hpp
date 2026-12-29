#pragma once

#include <array>
#include <cstdint>
#include <string>
#include <vector>

struct XModelLodDef {
    float distance = 0.0f;
    std::string name;
    std::vector<std::string> materials;
};

struct XModelDef {
    uint8_t flags = 0;
    std::array<float, 3> mins = {0, 0, 0};
    std::array<float, 3> maxs = {0, 0, 0};
    std::vector<XModelLodDef> lods;
    int32_t collisionLod = -1;
    int32_t collSurfCount = 0;
    bool ok = false;
    std::string errorReason;
};

struct XBoneDef {
    std::string name;
    int parent = -1;
    std::array<float, 3> pos = {0, 0, 0};
    std::array<float, 4> quat = {0, 0, 0, 1}; // x, y, z, w
};

struct XVertexPosed {
    float px = 0, py = 0, pz = 0;
    float nx = 0, ny = 0, nz = 1;
    float u = 0, v = 0;
    uint8_t r = 255, g = 255, b = 255, a = 255;
};

struct XSurfaceMesh {
    int bone = -1;
    bool skinned = false;
    std::vector<XVertexPosed> verts;
    std::vector<uint16_t> indices;
};

struct XAnimNoteDef {
    std::string name;
    uint16_t frame = 0;
};

struct XAnimHeader {
    uint16_t frameCount = 0;
    uint16_t framerate = 30;
    bool looping = false;
    bool delta = false;
    std::vector<std::string> bones;
    std::vector<XAnimNoteDef> notes;
    bool ok = false;
};

XModelDef parseXModel(const std::vector<uint8_t>& bytes);
std::vector<XBoneDef> parseXModelParts(const std::vector<uint8_t>& bytes);
std::vector<XSurfaceMesh> parseXModelSurfsBindPose(const std::vector<uint8_t>& bytes,
                                                   const std::vector<XBoneDef>& bones);
XAnimHeader parseXAnimHeader(const std::vector<uint8_t>& bytes);
