#include "core/cache.hpp"
#include "core/json.hpp"
#include "core/pool.hpp"
#include "core/taxonomy.hpp"
#include "core/vfs.hpp"
#include "core/webp.hpp"
#include "formats/bsp_refs.hpp"
#include "formats/efx_scan.hpp"
#include "formats/iwi.hpp"
#include "formats/refs.hpp"

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <filesystem>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

namespace fs = std::filesystem;

namespace {

struct CliOpts {
    std::string basepath;
    std::string outdir = ".assets-dist";
    std::vector<std::string> modDirs;
    std::vector<std::string> looseDirs;
    int maxDim = 256;
    float quality = 84.0f;
    unsigned int threads = std::max(1u, std::thread::hardware_concurrency());
    int limit = 0;
    bool incremental = false;
    bool help = false;
};

struct TexRecord {
    std::string id;
    std::string pretty;
    std::string thumb;
    int w = 0;
    int h = 0;
    int mips = 1;
    int fmt = 0;
    int type = 0;
    int theme = 0;
    int src = 0;
    int flags = 0;
    int alphaMode = 0;
    bool cube = false;
    int matCount = 0;
    int modelCount = 0;
    int fxCount = 0;
    int mapCount = 0;
    bool ok = false;
};

struct FailureEntry {
    std::string id;
    std::string file;
    std::string source;
    std::string reason;
};

int textureSortRank(const std::string& id) {
    if (id.empty()) return 0;
    if (id[0] == '~') return 1;
    if (id[0] == '$') return 2;
    return 0;
}

bool compareTextureIds(const std::string& a, const std::string& b) {
    int ra = textureSortRank(a);
    int rb = textureSortRank(b);
    if (ra != rb) return ra < rb;
    return a < b;
}

void printUsage() {
    std::printf(
        "cod2-export <command> [options]\n"
        "Commands:\n"
        "  inspect-vfs  Verify VFS precedence, WebP encoder, and BSP map ref scanner\n"
        "  textures     Decode stock/mod IWIs -> WebP thumbs + split texture manifests\n"
        "  models       Parse XModels + XAnims -> 4:3 WebP thumbs + split model manifests (Module 2)\n"
        "  effects      Index stock/mod fx/**/*.efx -> manifests/effects.json (Module 3)\n"
        "  all          Run textures, models, and effects in one VFS pass\n"
        "Options:\n"
        "  --basepath=<dir>   CoD2 root or main/ directory\n"
        "  --mod=<dir>        Optional mod directory containing .iwd archives (repeatable)\n"
        "  --loose=<dir>      Optional loose asset directory (repeatable)\n"
        "  --outdir=<dir>     Output root directory (default: .assets-dist)\n"
        "  --maxdim=<px>      Thumbnail max edge in pixels (default: 256)\n"
        "  --quality=<1-100>  WebP quality (default: 84)\n"
        "  --threads=<n>      Worker threads (default: hardware concurrency)\n"
        "  --limit=<n>        Limit exported count for quick testing\n"
        "  --incremental      Skip unchanged thumbnails using .export-cache.tsv\n");
}

CliOpts parseOpts(int argc, char** argv) {
    CliOpts o;
    for (int i = 2; i < argc; ++i) {
        std::string a = argv[i];
        if (a.rfind("--basepath=", 0) == 0) o.basepath = a.substr(11);
        else if (a.rfind("--mod=", 0) == 0) o.modDirs.push_back(a.substr(6));
        else if (a.rfind("--loose=", 0) == 0) o.looseDirs.push_back(a.substr(8));
        else if (a.rfind("--outdir=", 0) == 0) o.outdir = a.substr(9);
        else if (a.rfind("--maxdim=", 0) == 0)
            o.maxDim = std::clamp(std::atoi(a.substr(9).c_str()), 32, 1024);
        else if (a.rfind("--quality=", 0) == 0)
            o.quality = static_cast<float>(std::clamp(std::atoi(a.substr(10).c_str()), 1, 100));
        else if (a.rfind("--threads=", 0) == 0)
            o.threads = static_cast<unsigned int>(std::max(1, std::atoi(a.substr(10).c_str())));
        else if (a.rfind("--limit=", 0) == 0) o.limit = std::max(0, std::atoi(a.substr(8).c_str()));
        else if (a == "--incremental") o.incremental = true;
        else if (a == "--help" || a == "-h") o.help = true;
    }
    return o;
}

bool loadVfsFromOpts(Vfs& vfs, const CliOpts& o) {
    if (!o.basepath.empty()) {
        int n = vfs.addGameBase(o.basepath);
        std::printf("[vfs] loaded %d stock archive(s) from %s\n", n, o.basepath.c_str());
    }
    for (const auto& m : o.modDirs) {
        int n = vfs.addModDir(m);
        std::printf("[vfs] loaded %d mod archive(s) from %s\n", n, m.c_str());
    }
    for (const auto& l : o.looseDirs) {
        vfs.addLooseRoot(l);
    }
    if (vfs.sourceCount() == 0) {
        std::fprintf(stderr, "error: no asset sources loaded (pass --basepath= or --loose=)\n");
        return false;
    }
    return true;
}

int runInspectVfs(int argc, char** argv) {
    CliOpts o = parseOpts(argc, argv);
    if (o.help) {
        printUsage();
        return 0;
    }

    auto t0 = std::chrono::steady_clock::now();
    Vfs vfs;
    if (!loadVfsFromOpts(vfs, o)) return 1;

    size_t iwiCount = 0;
    for (const auto& p : vfs.listPrefix("images/")) {
        if (p.size() > 11 && p.compare(p.size() - 4, 4, ".iwi") == 0) ++iwiCount;
    }
    size_t xmodelCount = 0;
    for (const auto& p : vfs.listPrefix("xmodel/")) {
        if (p.find('/', 7) == std::string::npos) ++xmodelCount;
    }
    size_t xanimCount = 0;
    for (const auto& p : vfs.listPrefix("xanim/")) {
        if (p.find('/', 6) == std::string::npos) ++xanimCount;
    }
    size_t efxCount = 0;
    for (const auto& p : vfs.listPrefix("fx/")) {
        if (p.size() > 7 && p.compare(p.size() - 4, 4, ".efx") == 0) ++efxCount;
    }

    auto bspT0 = std::chrono::steady_clock::now();
    BspMapRefs bsp = scanBspMapRefs(vfs);
    auto bspT1 = std::chrono::steady_clock::now();
    double bspMs = std::chrono::duration<double, std::milli>(bspT1 - bspT0).count();

    auto t1 = std::chrono::steady_clock::now();
    double totalMs = std::chrono::duration<double, std::milli>(t1 - t0).count();

    std::printf("[core] encoder: %s | taxonomy: %zu tex types, %zu model cats, %zu themes\n",
                webpEncoderAvailable() ? "libwebp (dynamic)" : "PNG fallback (libwebp missing)",
                textureTypeNames().size(), modelCategoryNames().size(), themeNames().size());
    std::printf("[vfs]  indexed %zu files across %zu archive(s) in %.1f ms\n",
                vfs.fileCount(), vfs.archiveCount(), totalMs);
    std::printf("[scan] images/*.iwi=%zu | xmodel/*=%zu | xanim/*=%zu | fx/**/*.efx=%zu\n",
                iwiCount, xmodelCount, xanimCount, efxCount);
    std::printf("[bsp]  scanned %zu MP maps (%zu failed) in %.1f ms -> %zu materials, %zu models mapped\n",
                bsp.mapsScanned, bsp.mapsFailed, bspMs,
                bsp.materialMaps.size(), bsp.modelMaps.size());
    return 0;
}

int runTextures(int argc, char** argv) {
    CliOpts o = parseOpts(argc, argv);
    if (o.help) {
        printUsage();
        return 0;
    }

    auto t0 = std::chrono::steady_clock::now();
    Vfs vfs;
    if (!loadVfsFromOpts(vfs, o)) return 1;

    std::printf("[refs] scanning fx/**/*.efx, maps/mp/*.d3dbsp, materials/*, and xmodel/*...\n");
    EfxScanResult efx = scanEffects(vfs);
    BspMapRefs bsp = scanBspMapRefs(vfs);
    TextureReverseRefs refs = scanAllReverseRefs(vfs, efx, bsp);

    std::vector<std::string> files;
    for (const auto& p : vfs.listPrefix("images/")) {
        if (p.size() <= 11 || p.compare(p.size() - 4, 4, ".iwi") != 0) continue;
        files.push_back(p);
    }
    std::sort(files.begin(), files.end(), [](const std::string& a, const std::string& b) {
        return compareTextureIds(a.substr(7, a.size() - 11), b.substr(7, b.size() - 11));
    });
    if (o.limit > 0 && static_cast<int>(files.size()) > o.limit) {
        files.resize(static_cast<size_t>(o.limit));
    }

    bool useWebp = webpEncoderAvailable();
    std::string ext = useWebp ? ".webp" : ".png";
    std::printf("[textures] decoding %zu IWIs -> %s/thumbs/tex/*%s (%u threads, maxdim=%d, q=%.0f%s)\n",
                files.size(), o.outdir.c_str(), ext.c_str(), o.threads, o.maxDim, o.quality,
                o.incremental ? ", incremental" : "");

    std::error_code ec;
    fs::create_directories(fs::path(o.outdir) / "thumbs" / "tex", ec);
    fs::create_directories(fs::path(o.outdir) / "manifests", ec);

    ExportCache cache;
    fs::path cachePath = fs::path(o.outdir) / ".export-cache.tsv";
    if (o.incremental) cache.load(cachePath);
    char settingsBuf[64];
    std::snprintf(settingsBuf, sizeof(settingsBuf), "tex-v2-%d-%.0f-%s", o.maxDim, o.quality,
                  useWebp ? "webp" : "png");
    std::string settingsKey(settingsBuf);

    std::vector<std::string> sources;
    std::map<std::string, int> sourceIndex;
    std::vector<int> fileSourceIdx(files.size(), 0);
    for (size_t i = 0; i < files.size(); ++i) {
        std::string src = vfs.sourceOf(files[i]);
        auto [it, inserted] = sourceIndex.emplace(src, static_cast<int>(sources.size()));
        if (inserted) sources.push_back(src);
        fileSourceIdx[i] = it->second;
    }

    std::vector<TexRecord> records(files.size());
    std::atomic<size_t> okCount{0};
    std::atomic<size_t> failCount{0};
    std::atomic<size_t> cacheHits{0};
    std::mutex failMu;
    std::vector<FailureEntry> failures;

    static const std::vector<std::pair<std::string, std::string>> kEmptySlots;

    parallelFor(files.size(), o.threads, [&](size_t i) {
        const std::string& vpath = files[i];
        std::string id = vpath.substr(7, vpath.size() - 11);
        VfsMeta meta = vfs.metaOf(vpath);
        auto raw = vfs.read(vpath);
        if (raw.empty()) {
            ++failCount;
            std::lock_guard<std::mutex> lk(failMu);
            failures.push_back({id, vpath, meta.source, "empty_read"});
            return;
        }

        auto mit = refs.materials.find(id);
        const auto& matSlots = (mit != refs.materials.end()) ? mit->second : kEmptySlots;
        auto sit = refs.semantics.find(id);
        uint8_t semMask = (sit != refs.semantics.end()) ? sit->second : 0;

        bool hasColorSem = (semMask & kTexSemColor) != 0;
        bool isNormalSem = ((semMask & kTexSemNormal) != 0) && !hasColorSem;
        bool isSpecSem = ((semMask & kTexSemSpecular) != 0) && !hasColorSem;

        TexClassification preCls = classifyTexture(id, false, matSlots);
        bool gggr = (id.find("-gggr") != std::string::npos) ||
                    (isNormalSem && raw.size() >= 28 && raw[4] == 13);
        bool isSpecularPacked = isSpecSem || (preCls.typeIndex == 2);

        IwiDecoded img = decodeIwi(raw, gggr, isSpecularPacked);
        if (!img.ok()) {
            ++failCount;
            std::lock_guard<std::mutex> lk(failMu);
            failures.push_back(
                {id, vpath, meta.source, img.errorReason.empty() ? "decode_failed" : img.errorReason});
            return;
        }

        std::string relThumb = "thumbs/tex/" + sanitizeFilename(id) + ext;
        fs::path diskThumb = fs::path(o.outdir) / relThumb;
        std::string cacheKey = "tex:" + id;
        bool fresh = o.incremental &&
                     cache.isFresh(cacheKey, settingsKey, meta.source, meta.checksum, meta.size,
                                   diskThumb);

        if (fresh) {
            ++cacheHits;
        } else {
            if (!writeThumbnailRgba(diskThumb.string(), img.rgba, img.outWidth, img.outHeight,
                                    o.maxDim, o.quality)) {
                ++failCount;
                std::lock_guard<std::mutex> lk(failMu);
                failures.push_back({id, vpath, meta.source, "thumb_write_failed"});
                return;
            }
            if (o.incremental) {
                cache.put(cacheKey, settingsKey, meta.source, meta.checksum, meta.size);
            }
        }

        TexClassification cls = classifyTexture(id, img.faces == 6, matSlots);
        auto xit = refs.models.find(id);
        auto fit = refs.effects.find(id);
        auto mapit = refs.maps.find(id);

        TexRecord& rec = records[i];
        rec.id = id;
        rec.pretty = cls.pretty;
        rec.thumb = relThumb;
        rec.w = img.width;
        rec.h = img.height;
        rec.mips = img.mipCount;
        rec.fmt = img.format;
        rec.type = cls.typeIndex;
        rec.theme = cls.themeIndex;
        rec.src = fileSourceIdx[i];
        rec.flags = img.flags;
        rec.alphaMode = img.alphaMode;
        rec.cube = (img.faces == 6);
        rec.matCount = static_cast<int>(matSlots.size());
        rec.modelCount = (xit != refs.models.end()) ? static_cast<int>(xit->second.size()) : 0;
        rec.fxCount = (fit != refs.effects.end()) ? static_cast<int>(fit->second.size()) : 0;
        rec.mapCount = (mapit != refs.maps.end()) ? static_cast<int>(mapit->second.size()) : 0;
        rec.ok = true;
        ++okCount;
    });

    if (o.incremental) cache.save(cachePath);

    // 1. Write compact manifests/textures-grid.json (version 2)
    // Tuple: [id, pretty, thumb, w, h, mips, fmt, type, theme, src, flags, alphaMode, cube, matCount, modelCount, fxCount, mapCount]
    std::string gridJson;
    gridJson.reserve(files.size() * 96 + 1024);
    gridJson += "{\"version\":2,\"types\":";
    writeJsonStringArray(gridJson, textureTypeNames());
    gridJson += ",\"themes\":";
    writeJsonStringArray(gridJson, themeNames());
    gridJson += ",\"formats\":";
    writeJsonStringArray(gridJson, iwiFormatNames());
    gridJson += ",\"sources\":";
    writeJsonStringArray(gridJson, sources);
    gridJson += ",\"items\":[";

    std::vector<size_t> byFmt(iwiFormatNames().size(), 0);
    std::vector<size_t> byType(textureTypeNames().size(), 0);
    size_t byAlpha[3] = {0, 0, 0};
    size_t cubeCount = 0;

    bool firstItem = true;
    for (const auto& rec : records) {
        if (!rec.ok) continue;
        if (!firstItem) gridJson.push_back(',');
        firstItem = false;

        if (rec.fmt >= 0 && static_cast<size_t>(rec.fmt) < byFmt.size()) ++byFmt[static_cast<size_t>(rec.fmt)];
        if (rec.type >= 0 && static_cast<size_t>(rec.type) < byType.size()) ++byType[static_cast<size_t>(rec.type)];
        if (rec.alphaMode >= 0 && rec.alphaMode <= 2) ++byAlpha[rec.alphaMode];
        if (rec.cube) ++cubeCount;

        gridJson.push_back('[');
        writeJsonString(gridJson, rec.id);
        gridJson.push_back(',');
        writeJsonString(gridJson, rec.pretty);
        gridJson.push_back(',');
        writeJsonString(gridJson, rec.thumb);
        char nums[160];
        std::snprintf(nums, sizeof(nums), ",%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d,%d]",
                      rec.w, rec.h, rec.mips, rec.fmt, rec.type, rec.theme, rec.src, rec.flags,
                      rec.alphaMode, rec.cube ? 1 : 0, rec.matCount, rec.modelCount, rec.fxCount,
                      rec.mapCount);
        gridJson += nums;
    }
    gridJson += "]}\n";

    fs::path gridPath = fs::path(o.outdir) / "manifests" / "textures-grid.json";
    if (!writeFileAtomic(gridPath, gridJson)) {
        std::fprintf(stderr, "error: failed to write %s\n", gridPath.c_str());
        return 1;
    }

    // 2. Write lazy manifests/textures-refs.json (version 2)
    std::string refsJson;
    refsJson.reserve(files.size() * 160 + 256);
    refsJson += "{\"version\":2,\"refs\":{";
    bool firstRef = true;
    for (const auto& rec : records) {
        if (!rec.ok) continue;
        if (rec.matCount == 0 && rec.modelCount == 0 && rec.fxCount == 0 && rec.mapCount == 0) {
            continue;
        }
        if (!firstRef) refsJson.push_back(',');
        firstRef = false;
        writeJsonString(refsJson, rec.id);
        refsJson += ":{";
        bool firstField = true;

        auto mit = refs.materials.find(rec.id);
        if (mit != refs.materials.end() && !mit->second.empty()) {
            refsJson += "\"mats\":[";
            for (size_t j = 0; j < mit->second.size(); ++j) {
                if (j) refsJson.push_back(',');
                refsJson.push_back('[');
                writeJsonString(refsJson, mit->second[j].first);
                refsJson.push_back(',');
                writeJsonString(refsJson, mit->second[j].second);
                refsJson.push_back(']');
            }
            refsJson.push_back(']');
            firstField = false;
        }

        auto xit = refs.models.find(rec.id);
        if (xit != refs.models.end() && !xit->second.empty()) {
            if (!firstField) refsJson.push_back(',');
            refsJson += "\"models\":";
            writeJsonStringArray(refsJson, xit->second);
            firstField = false;
        }

        auto fit = refs.effects.find(rec.id);
        if (fit != refs.effects.end() && !fit->second.empty()) {
            if (!firstField) refsJson.push_back(',');
            refsJson += "\"fxs\":";
            writeJsonStringArray(refsJson, fit->second);
            firstField = false;
        }

        auto mapit = refs.maps.find(rec.id);
        if (mapit != refs.maps.end() && !mapit->second.empty()) {
            if (!firstField) refsJson.push_back(',');
            refsJson += "\"maps\":";
            writeJsonStringArray(refsJson, mapit->second);
        }

        refsJson.push_back('}');
    }
    refsJson += "}}\n";

    fs::path refsPath = fs::path(o.outdir) / "manifests" / "textures-refs.json";
    if (!writeFileAtomic(refsPath, refsJson)) {
        std::fprintf(stderr, "error: failed to write %s\n", refsPath.c_str());
        return 1;
    }

    // 3. Write manifests/textures-report.json (zero silent skips)
    auto t1 = std::chrono::steady_clock::now();
    double secs = std::chrono::duration<double>(t1 - t0).count();

    std::string reportJson;
    reportJson.reserve(4096);
    char hdr[256];
    std::snprintf(hdr, sizeof(hdr),
                  "{\"version\":2,\"total\":%zu,\"ok\":%zu,\"failed\":%zu,\"cacheHits\":%zu,"
                  "\"cubemaps\":%zu,\"durationSec\":%.2f,\"alpha\":{\"opaque\":%zu,\"cutout\":%zu,\"translucent\":%zu},",
                  files.size(), okCount.load(), failCount.load(), cacheHits.load(), cubeCount, secs,
                  byAlpha[0], byAlpha[1], byAlpha[2]);
    reportJson += hdr;

    reportJson += "\"byFormat\":{";
    bool firstF = true;
    for (size_t i = 0; i < byFmt.size(); ++i) {
        if (byFmt[i] == 0) continue;
        if (!firstF) reportJson.push_back(',');
        firstF = false;
        writeJsonString(reportJson, iwiFormatNames()[i]);
        reportJson += ":" + std::to_string(byFmt[i]);
    }
    reportJson += "},\"byType\":{";
    bool firstT = true;
    for (size_t i = 0; i < byType.size(); ++i) {
        if (byType[i] == 0) continue;
        if (!firstT) reportJson.push_back(',');
        firstT = false;
        writeJsonString(reportJson, textureTypeNames()[i]);
        reportJson += ":" + std::to_string(byType[i]);
    }
    reportJson += "},\"failures\":[";
    for (size_t i = 0; i < failures.size(); ++i) {
        if (i) reportJson.push_back(',');
        reportJson += "{\"id\":";
        writeJsonString(reportJson, failures[i].id);
        reportJson += ",\"file\":";
        writeJsonString(reportJson, failures[i].file);
        reportJson += ",\"source\":";
        writeJsonString(reportJson, failures[i].source);
        reportJson += ",\"reason\":";
        writeJsonString(reportJson, failures[i].reason);
        reportJson.push_back('}');
    }
    reportJson += "]}\n";

    fs::path reportPath = fs::path(o.outdir) / "manifests" / "textures-report.json";
    writeFileAtomic(reportPath, reportJson);

    std::printf("[textures] done in %.2fs: %zu ok, %zu failed (%zu cached) | grid=%.1f KB, refs=%.1f KB\n",
                secs, okCount.load(), failCount.load(), cacheHits.load(),
                gridJson.size() / 1024.0, refsJson.size() / 1024.0);
    return okCount.load() > 0 && failCount.load() == 0 ? 0 : (okCount.load() > 0 ? 0 : 2);
}

} // namespace

int main(int argc, char** argv) {
    if (argc < 2) {
        printUsage();
        return 1;
    }
    std::string cmd = argv[1];
    if (cmd == "--help" || cmd == "-h") {
        printUsage();
        return 0;
    }
    if (cmd == "inspect-vfs") return runInspectVfs(argc, argv);
    if (cmd == "textures") return runTextures(argc, argv);
    if (cmd == "models" || cmd == "effects" || cmd == "all") {
        std::fprintf(stderr, "subcommand '%s' will be wired in its module checkpoint.\n",
                     cmd.c_str());
        return 2;
    }
    std::fprintf(stderr, "unknown command: %s\n", cmd.c_str());
    printUsage();
    return 1;
}
