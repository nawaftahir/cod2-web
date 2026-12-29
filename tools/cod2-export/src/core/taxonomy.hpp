#pragma once

#include <string>
#include <utility>
#include <vector>

struct TexClassification {
    int typeIndex = 0;
    int themeIndex = 0;
    std::string pretty;
};

struct ModelClassification {
    int categoryIndex = 0;
    int themeIndex = 0;
    std::string pretty;
};

struct EffectClassification {
    int categoryIndex = 0;
    int themeIndex = 0;
    std::string pretty;
};

const std::vector<std::string>& textureTypeNames();
const std::vector<std::string>& modelCategoryNames();
const std::vector<std::string>& effectCategoryNames();
const std::vector<std::string>& effectElementTypeNames();
const std::vector<std::string>& themeNames();
const std::vector<std::string>& iwiFormatNames();

std::string prettifyAssetId(const std::string& raw);
std::string sanitizeFilename(const std::string& id);
int classifyTheme(const std::string& rawName);

TexClassification classifyTexture(const std::string& rawName,
                                  bool isCubemap,
                                  const std::vector<std::pair<std::string, std::string>>& matSlots);

ModelClassification classifyModel(const std::string& rawName, int boneCount, bool skinned);
EffectClassification classifyEffect(const std::string& rawName);
