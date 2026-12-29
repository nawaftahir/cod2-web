#pragma once

#include <cstdint>
#include <filesystem>
#include <mutex>
#include <string>
#include <unordered_map>

struct CacheEntry {
    std::string settings;
    std::string source;
    uint32_t crc32 = 0;
    uint64_t size = 0;
};

class ExportCache {
public:
    bool load(const std::filesystem::path& cachePath);
    bool save(const std::filesystem::path& cachePath) const;

    bool isFresh(const std::string& key,
                 const std::string& settings,
                 const std::string& source,
                 uint32_t crc32,
                 uint64_t size,
                 const std::filesystem::path& outputFile) const;

    void put(const std::string& key,
             const std::string& settings,
             const std::string& source,
             uint32_t crc32,
             uint64_t size);

    size_t size() const;

private:
    mutable std::mutex mu_;
    std::unordered_map<std::string, CacheEntry> entries_;
};
