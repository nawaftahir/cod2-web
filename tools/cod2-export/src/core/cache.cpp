#include "core/cache.hpp"
#include "core/json.hpp"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>

bool ExportCache::load(const std::filesystem::path& cachePath) {
    std::ifstream f(cachePath);
    if (!f) return false;

    std::lock_guard<std::mutex> lk(mu_);
    entries_.clear();
    std::string line;
    while (std::getline(f, line)) {
        if (line.empty() || line[0] == '#') continue;
        std::vector<std::string> parts;
        size_t start = 0;
        while (start <= line.size()) {
            size_t tab = line.find('\t', start);
            if (tab == std::string::npos) {
                parts.push_back(line.substr(start));
                break;
            }
            parts.push_back(line.substr(start, tab - start));
            start = tab + 1;
        }
        if (parts.size() < 5) continue;
        CacheEntry e;
        e.settings = parts[1];
        e.source = parts[2];
        e.crc32 = static_cast<uint32_t>(std::strtoul(parts[3].c_str(), nullptr, 16));
        e.size = std::strtoull(parts[4].c_str(), nullptr, 10);
        entries_[parts[0]] = std::move(e);
    }
    return true;
}

bool ExportCache::save(const std::filesystem::path& cachePath) const {
    std::lock_guard<std::mutex> lk(mu_);
    std::string buf;
    buf.reserve(entries_.size() * 72 + 64);
    buf += "# cod2-export incremental cache v1\n";
    for (const auto& [key, e] : entries_) {
        char numBuf[48];
        std::snprintf(numBuf, sizeof(numBuf), "%08x\t%llu", e.crc32,
                      static_cast<unsigned long long>(e.size));
        buf += key;
        buf.push_back('\t');
        buf += e.settings;
        buf.push_back('\t');
        buf += e.source;
        buf.push_back('\t');
        buf += numBuf;
        buf.push_back('\n');
    }
    return writeFileAtomic(cachePath, buf);
}

bool ExportCache::isFresh(const std::string& key,
                          const std::string& settings,
                          const std::string& source,
                          uint32_t crc32,
                          uint64_t size,
                          const std::filesystem::path& outputFile) const {
    std::lock_guard<std::mutex> lk(mu_);
    auto it = entries_.find(key);
    if (it == entries_.end()) return false;
    const auto& e = it->second;
    if (e.settings != settings || e.source != source || e.crc32 != crc32 || e.size != size) {
        return false;
    }
    std::error_code ec;
    return std::filesystem::is_regular_file(outputFile, ec);
}

void ExportCache::put(const std::string& key,
                      const std::string& settings,
                      const std::string& source,
                      uint32_t crc32,
                      uint64_t size) {
    std::lock_guard<std::mutex> lk(mu_);
    entries_[key] = CacheEntry{settings, source, crc32, size};
}

size_t ExportCache::size() const {
    std::lock_guard<std::mutex> lk(mu_);
    return entries_.size();
}
