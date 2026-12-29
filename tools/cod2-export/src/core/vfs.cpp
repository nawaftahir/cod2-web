#include "core/vfs.hpp"
#include "miniz.h"

#include <algorithm>
#include <cstdio>
#include <cstring>
#include <filesystem>

namespace fs = std::filesystem;

namespace {

uint32_t hashLooseMeta(uint64_t size, int64_t mtimeTicks) {
    uint64_t h = 14695981039346656037ULL;
    auto mix = [&](uint64_t v) {
        for (int i = 0; i < 8; ++i) {
            h ^= (v >> (i * 8)) & 0xFFu;
            h *= 1099511628211ULL;
        }
    };
    mix(size);
    mix(static_cast<uint64_t>(mtimeTicks));
    return static_cast<uint32_t>(h ^ (h >> 32));
}

} // namespace

std::string Vfs::normalize(std::string s) {
    for (char& c : s) {
        if (c >= 'A' && c <= 'Z') {
            c = static_cast<char>(c + 32);
        } else if (c == '\\') {
            c = '/';
        }
    }
    return s;
}

Vfs::~Vfs() {
    for (auto& a : archives_) {
        if (a && a->zip) {
            auto* z = static_cast<mz_zip_archive*>(a->zip);
            mz_zip_reader_end(z);
            delete z;
        }
    }
}

bool Vfs::addIwd(const std::string& path) {
    auto* zip = new mz_zip_archive();
    std::memset(zip, 0, sizeof(*zip));
    if (!mz_zip_reader_init_file(zip, path.c_str(), 0)) {
        delete zip;
        return false;
    }

    auto arc = std::make_unique<Archive>();
    arc->zip = zip;
    arc->name = fs::path(path).filename().string();
    int archiveIdx = static_cast<int>(archives_.size());

    mz_uint count = mz_zip_reader_get_num_files(zip);
    for (mz_uint i = 0; i < count; ++i) {
        if (mz_zip_reader_is_file_a_directory(zip, i)) continue;
        mz_zip_archive_file_stat st;
        if (!mz_zip_reader_file_stat(zip, i, &st)) continue;
        index_[normalize(st.m_filename)] = VfsEntry{
            archiveIdx,
            arc->name,
            st.m_filename,
            static_cast<int>(i),
            st.m_crc32,
            st.m_uncomp_size,
        };
    }

    archives_.push_back(std::move(arc));
    return true;
}

void Vfs::addLooseRoot(const std::string& dir) {
    std::error_code ec;
    fs::path root(dir);
    if (!fs::is_directory(root, ec)) return;
    ++looseRoots_;
    std::string label = "loose:" + root.filename().string();

    for (auto it = fs::recursive_directory_iterator(
             root, fs::directory_options::skip_permission_denied, ec);
         it != fs::recursive_directory_iterator(); it.increment(ec)) {
        if (ec) {
            ec.clear();
            continue;
        }
        if (!it->is_regular_file(ec)) continue;
        std::string rel = fs::relative(it->path(), root, ec).generic_string();
        if (rel.empty()) continue;
        uint64_t fsz = it->file_size(ec);
        auto wt = it->last_write_time(ec).time_since_epoch().count();
        index_[normalize(rel)] = VfsEntry{
            -1,
            label,
            it->path().string(),
            0,
            hashLooseMeta(fsz, static_cast<int64_t>(wt)),
            fsz,
        };
    }
}

int Vfs::addGameBase(const std::string& basePath) {
    std::error_code ec;
    fs::path mainDir(basePath);
    if (fs::is_directory(mainDir / "main", ec) &&
        fs::exists(mainDir / "main" / "iw_00.iwd", ec)) {
        mainDir /= "main";
    }
    if (!fs::is_directory(mainDir, ec)) return 0;

    int added = 0;
    auto tryAdd = [&](const std::string& filename) {
        fs::path p = mainDir / filename;
        if (fs::exists(p, ec) && addIwd(p.string())) ++added;
    };

    // Exact CoD2 FS_Startup precedence: localized archives sit behind iw_00..iw_15.
    for (int i = 0; i <= 20; ++i) {
        char buf[64];
        std::snprintf(buf, sizeof(buf), "localized_english_iw%02d.iwd", i);
        tryAdd(buf);
    }
    for (int i = 0; i <= 30; ++i) {
        char buf[32];
        std::snprintf(buf, sizeof(buf), "iw_%02d.iwd", i);
        tryAdd(buf);
    }
    return added;
}

int Vfs::addModDir(const std::string& modDir) {
    std::error_code ec;
    fs::path dir(modDir);
    if (!fs::is_directory(dir, ec)) return 0;

    std::vector<fs::path> iwds;
    for (const auto& entry : fs::directory_iterator(dir, ec)) {
        if (!entry.is_regular_file(ec)) continue;
        std::string ext = normalize(entry.path().extension().string());
        if (ext == ".iwd") iwds.push_back(entry.path());
    }
    std::sort(iwds.begin(), iwds.end(), [](const fs::path& a, const fs::path& b) {
        return Vfs::normalize(a.filename().string()) < Vfs::normalize(b.filename().string());
    });

    int added = 0;
    for (const auto& p : iwds) {
        if (addIwd(p.string())) ++added;
    }
    return added;
}

bool Vfs::exists(const std::string& vpath) const {
    return index_.find(normalize(vpath)) != index_.end();
}

std::vector<uint8_t> Vfs::read(const std::string& vpath) const {
    auto it = index_.find(normalize(vpath));
    if (it == index_.end()) return {};

    const VfsEntry& e = it->second;
    if (e.archive < 0) {
        FILE* f = std::fopen(e.diskPath.c_str(), "rb");
        if (!f) return {};
        std::fseek(f, 0, SEEK_END);
        long sz = std::ftell(f);
        std::fseek(f, 0, SEEK_SET);
        std::vector<uint8_t> out(sz > 0 ? static_cast<size_t>(sz) : 0);
        if (sz > 0 &&
            std::fread(out.data(), 1, static_cast<size_t>(sz), f) != static_cast<size_t>(sz)) {
            out.clear();
        }
        std::fclose(f);
        return out;
    }

    Archive& arc = *archives_[static_cast<size_t>(e.archive)];
    std::lock_guard<std::mutex> lock(arc.mu);
    size_t outSize = 0;
    void* ptr = mz_zip_reader_extract_to_heap(static_cast<mz_zip_archive*>(arc.zip),
                                              static_cast<mz_uint>(e.fileIndex), &outSize, 0);
    if (!ptr) return {};
    std::vector<uint8_t> out(static_cast<uint8_t*>(ptr), static_cast<uint8_t*>(ptr) + outSize);
    mz_free(ptr);
    return out;
}

std::string Vfs::sourceOf(const std::string& vpath) const {
    auto it = index_.find(normalize(vpath));
    return it == index_.end() ? std::string() : it->second.source;
}

VfsMeta Vfs::metaOf(const std::string& vpath) const {
    auto it = index_.find(normalize(vpath));
    if (it == index_.end()) return {};
    return VfsMeta{it->second.source, it->second.checksum, it->second.size, true};
}

std::vector<std::string> Vfs::listPrefix(const std::string& prefix) const {
    std::vector<std::string> out;
    std::string p = normalize(prefix);
    for (auto it = index_.lower_bound(p); it != index_.end(); ++it) {
        if (it->first.compare(0, p.size(), p) != 0) break;
        out.push_back(it->first);
    }
    return out;
}
