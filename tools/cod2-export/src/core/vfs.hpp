#pragma once

#include <cstdint>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

struct VfsEntry {
    int archive = -1;
    std::string source;
    std::string diskPath;
    int fileIndex = 0;
    uint32_t checksum = 0;
    uint64_t size = 0;
};

struct VfsMeta {
    std::string source;
    uint32_t checksum = 0;
    uint64_t size = 0;
    bool found = false;
};

class Vfs {
public:
    Vfs() = default;
    ~Vfs();

    Vfs(const Vfs&) = delete;
    Vfs& operator=(const Vfs&) = delete;

    static std::string normalize(std::string s);

    bool addIwd(const std::string& path);
    void addLooseRoot(const std::string& dir);
    int addGameBase(const std::string& basePath);
    int addModDir(const std::string& modDir);

    bool exists(const std::string& vpath) const;
    std::vector<uint8_t> read(const std::string& vpath) const;
    std::string sourceOf(const std::string& vpath) const;
    VfsMeta metaOf(const std::string& vpath) const;
    std::vector<std::string> listPrefix(const std::string& prefix) const;

    size_t sourceCount() const { return archives_.size() + looseRoots_; }
    size_t archiveCount() const { return archives_.size(); }
    size_t fileCount() const { return index_.size(); }

private:
    struct Archive {
        void* zip = nullptr;
        std::string name;
        std::mutex mu;
    };

    std::vector<std::unique_ptr<Archive>> archives_;
    size_t looseRoots_ = 0;
    std::map<std::string, VfsEntry> index_;
};
