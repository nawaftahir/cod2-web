#include "formats/efx_scan.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdlib>
#include <functional>
#include <regex>
#include <set>

namespace {

int elementTypeBit(const std::string& low) {
    static const char* kTypes[12] = {
        "particle",         "line",     "tail",        "cylinder",
        "emitter",          "decal",    "orientedparticle", "fxrunner",
        "light",            "camerashake", "flash",    "cloud",
    };
    for (int i = 0; i < 12; ++i) {
        if (low == kTypes[i]) return i;
    }
    return -1;
}

std::string normalizeEfxPath(std::string raw) {
    raw = Vfs::normalize(std::move(raw));
    while (!raw.empty() && raw[0] == '/') raw.erase(raw.begin());
    if (raw.rfind("fx/", 0) != 0) raw = "fx/" + raw;
    if (raw.size() < 4 || raw.compare(raw.size() - 4, 4, ".efx") != 0) raw += ".efx";
    return raw;
}

std::string efxNameFromPath(const std::string& path) {
    std::string n = path;
    if (n.rfind("fx/", 0) == 0) n = n.substr(3);
    if (n.size() > 4 && n.compare(n.size() - 4, 4, ".efx") == 0) n.resize(n.size() - 4);
    return n;
}

std::string stripGscComments(const std::vector<uint8_t>& raw) {
    std::string out;
    out.reserve(raw.size());
    size_t i = 0;
    size_t n = raw.size();
    while (i < n) {
        if (raw[i] == '/' && i + 1 < n && raw[i + 1] == '/') {
            i += 2;
            while (i < n && raw[i] != '\n') ++i;
            continue;
        }
        if (raw[i] == '/' && i + 1 < n && raw[i + 1] == '*') {
            i += 2;
            while (i + 1 < n && !(raw[i] == '*' && raw[i + 1] == '/')) {
                if (raw[i] == '\n') out.push_back('\n');
                ++i;
            }
            if (i + 1 < n) i += 2;
            continue;
        }
        out.push_back(static_cast<char>(raw[i++]));
    }
    return out;
}

std::string mpMapNameFromGscPath(const std::string& path) {
    if (path.rfind("maps/mp/", 0) != 0) return {};
    if (path.find('/', 8) != std::string::npos) return {};
    if (path.size() <= 12 || path.compare(path.size() - 4, 4, ".gsc") != 0) return {};
    std::string stem = path.substr(8, path.size() - 12);
    if (stem.rfind("mp_", 0) != 0) return {};
    if (stem.size() > 3 && stem.compare(stem.size() - 3, 3, "_fx") == 0) {
        stem.resize(stem.size() - 3);
    } else if (stem.size() > 4 && stem.compare(stem.size() - 4, 4, "_art") == 0) {
        stem.resize(stem.size() - 4);
    }
    return stem;
}

struct EfxLexer {
    const uint8_t* ptr = nullptr;
    size_t len = 0;
    size_t pos = 0;

    bool nextToken(std::string& tok, bool& newlineBefore) {
        newlineBefore = false;
        while (pos < len) {
            unsigned char c = ptr[pos];
            if (c == '\n') {
                newlineBefore = true;
                ++pos;
                continue;
            }
            if (std::isspace(c)) {
                ++pos;
                continue;
            }
            if (c == '/' && pos + 1 < len && ptr[pos + 1] == '/') {
                pos += 2;
                while (pos < len && ptr[pos] != '\n') ++pos;
                continue;
            }
            if (c == '/' && pos + 1 < len && ptr[pos + 1] == '*') {
                pos += 2;
                while (pos + 1 < len && !(ptr[pos] == '*' && ptr[pos + 1] == '/')) {
                    if (ptr[pos] == '\n') newlineBefore = true;
                    ++pos;
                }
                if (pos + 1 < len) pos += 2;
                continue;
            }
            break;
        }
        if (pos >= len) return false;

        char c = static_cast<char>(ptr[pos]);
        if (c == '{' || c == '}' || c == '[' || c == ']') {
            tok.assign(1, c);
            ++pos;
            return true;
        }
        if (c == '"') {
            ++pos;
            tok.clear();
            while (pos < len && ptr[pos] != '"') {
                tok.push_back(static_cast<char>(ptr[pos++]));
            }
            if (pos < len && ptr[pos] == '"') ++pos;
            return true;
        }
        tok.clear();
        while (pos < len) {
            unsigned char ch = ptr[pos];
            if (std::isspace(ch) || ch == '{' || ch == '}' || ch == '[' || ch == ']' || ch == '"') {
                break;
            }
            if (ch == '/' && pos + 1 < len && (ptr[pos + 1] == '/' || ptr[pos + 1] == '*')) break;
            tok.push_back(static_cast<char>(ch));
            ++pos;
        }
        return !tok.empty();
    }

    // Reads values belonging to the current key: either a `[ ... ]` list or remaining tokens on the same line.
    std::vector<std::string> readValueList() {
        std::vector<std::string> vals;
        size_t save = pos;
        std::string tok;
        bool nl = false;
        if (!nextToken(tok, nl)) return vals;
        if (tok == "[") {
            while (nextToken(tok, nl)) {
                if (tok == "]") break;
                if (tok == "{" || tok == "}") {
                    pos = save;
                    break;
                }
                vals.push_back(tok);
            }
            return vals;
        }
        if (nl || tok == "{" || tok == "}") {
            pos = save;
            return vals;
        }
        vals.push_back(tok);
        while (true) {
            size_t before = pos;
            if (!nextToken(tok, nl)) break;
            if (nl || tok == "{" || tok == "}" || tok == "[" || tok == "]") {
                pos = before;
                break;
            }
            vals.push_back(tok);
        }
        return vals;
    }

    void skipBraceBlock() {
        int depth = 1;
        std::string tok;
        bool nl = false;
        while (depth > 0 && nextToken(tok, nl)) {
            if (tok == "{") ++depth;
            else if (tok == "}") --depth;
        }
    }
};

} // namespace

EfxScanResult scanEffects(const Vfs& vfs) {
    EfxScanResult res;
    std::map<std::string, std::set<std::string>> matSets;
    std::map<std::string, std::set<std::string>> modelSets;
    std::map<std::string, std::set<std::string>> parentSets;
    std::map<std::string, std::vector<EfxElementRef>> elemRefsByPath;

    for (const std::string& path : vfs.listPrefix("fx/")) {
        if (path.size() <= 7 || path.compare(path.size() - 4, 4, ".efx") != 0) continue;
        auto data = vfs.read(path);
        if (data.empty()) continue;

        EfxSummary sum;
        sum.path = path;
        sum.name = efxNameFromPath(path);
        sum.source = vfs.sourceOf(path);

        std::set<std::string> mats;
        std::set<std::string> models;
        std::set<std::string> children;
        std::vector<EfxElementRef> elemRefs;

        EfxLexer lex{data.data(), data.size(), 0};
        std::string tok;
        bool nl = false;
        while (lex.nextToken(tok, nl)) {
            int bit = elementTypeBit(Vfs::normalize(tok));
            if (bit < 0) continue;

            std::string brace;
            bool bnl = false;
            if (!lex.nextToken(brace, bnl) || brace != "{") continue;

            ++sum.elCount;
            sum.elMask |= (1u << bit);
            ++sum.elTypeCounts[static_cast<size_t>(bit)];

            int maxDelay = 0;
            int maxLife = (bit == 7) ? 0 : 1; // FxRunner has 0 self life
            std::vector<std::string> elemChildren;
            int depth = 1;
            while (depth > 0 && lex.nextToken(tok, nl)) {
                if (tok == "{") {
                    lex.skipBraceBlock();
                    continue;
                }
                if (tok == "}") {
                    --depth;
                    continue;
                }
                std::string k = Vfs::normalize(tok);
                if (k == "shaders" || k == "shader") {
                    for (const auto& v : lex.readValueList()) {
                        std::string m = Vfs::normalize(v);
                        if (!m.empty()) mats.insert(m);
                    }
                } else if (k == "models" || k == "model") {
                    for (const auto& v : lex.readValueList()) {
                        std::string m = Vfs::normalize(v);
                        if (m.rfind("xmodel/", 0) == 0) m = m.substr(7);
                        if (!m.empty()) models.insert(m);
                    }
                } else if (k == "playfx" || k == "emitfx" || k == "impactfx" || k == "deathfx") {
                    for (const auto& v : lex.readValueList()) {
                        if (!v.empty()) {
                            std::string cp = normalizeEfxPath(v);
                            children.insert(cp);
                            elemChildren.push_back(cp);
                        }
                    }
                } else if (k == "life") {
                    for (const auto& v : lex.readValueList()) {
                        int n = std::atoi(v.c_str());
                        if (n > maxLife) maxLife = n;
                    }
                } else if (k == "delay") {
                    for (const auto& v : lex.readValueList()) {
                        int n = std::atoi(v.c_str());
                        if (n > maxDelay) maxDelay = n;
                    }
                }
            }
            int span = maxDelay + maxLife;
            if (span > sum.estDurationMs) sum.estDurationMs = span;
            elemRefs.push_back({span, std::move(elemChildren)});
        }

        sum.materials.assign(mats.begin(), mats.end());
        sum.models.assign(models.begin(), models.end());
        sum.children.assign(children.begin(), children.end());
        sum.childNames.reserve(sum.children.size());
        for (const auto& c : sum.children) {
            sum.childNames.push_back(efxNameFromPath(c));
        }
        // Cloud elements (weather snow/rain) are ambient looping effects
        if ((sum.elMask & (1u << 11)) != 0) {
            sum.looping = true;
        }

        for (const auto& m : sum.materials) matSets[m].insert(sum.name);
        for (const auto& m : sum.models) modelSets[m].insert(sum.name);
        for (const auto& c : sum.children) parentSets[c].insert(sum.path);

        elemRefsByPath[sum.path] = std::move(elemRefs);
        res.effects.push_back(std::move(sum));
    }

    // Scan map GSC scripts for MP map references and loopfx intervals
    std::map<std::string, std::set<std::string>> fxMaps;
    std::map<std::string, int> fxLoopDelayMs;

    static const std::regex kAssignedLoadFx(
        R"rx(level\._effect\s*\[\s*"([^"]+)"\s*\]\s*=\s*loadfx\s*\(\s*"([^"]+)"\s*\))rx",
        std::regex::ECMAScript | std::regex::icase);
    static const std::regex kAnyLoadFx(
        R"rx(loadfx\s*\(\s*"([^"]+)"\s*\))rx",
        std::regex::ECMAScript | std::regex::icase);
    static const std::regex kLoopFxCall(
        R"rx(loopfx\s*\(\s*"([^"]+)"\s*,\s*\([^)]*\)\s*,\s*([0-9.]+))rx",
        std::regex::ECMAScript | std::regex::icase);

    for (const std::string& path : vfs.listPrefix("maps/")) {
        if (path.size() <= 9 || path.compare(path.size() - 4, 4, ".gsc") != 0) continue;
        auto raw = vfs.read(path);
        if (raw.empty()) continue;
        std::string code = stripGscComments(raw);
        std::string mpMap = mpMapNameFromGscPath(path);

        std::map<std::string, std::string> effectIdToPath;
        for (auto it = std::sregex_iterator(code.begin(), code.end(), kAssignedLoadFx);
             it != std::sregex_iterator(); ++it) {
            std::string key = Vfs::normalize((*it)[1].str());
            std::string efxp = normalizeEfxPath((*it)[2].str());
            effectIdToPath[key] = efxp;
        }
        for (auto it = std::sregex_iterator(code.begin(), code.end(), kLoopFxCall);
             it != std::sregex_iterator(); ++it) {
            std::string key = Vfs::normalize((*it)[1].str());
            auto found = effectIdToPath.find(key);
            if (found == effectIdToPath.end()) continue;
            double delaySec = std::atof((*it)[2].str().c_str());
            int ms = std::clamp(static_cast<int>(std::lround(delaySec * 1000.0)), 100, 60000);
            auto dit = fxLoopDelayMs.find(found->second);
            if (dit == fxLoopDelayMs.end() || ms < dit->second) {
                fxLoopDelayMs[found->second] = ms;
            }
        }
        if (!mpMap.empty()) {
            for (auto it = std::sregex_iterator(code.begin(), code.end(), kAnyLoadFx);
                 it != std::sregex_iterator(); ++it) {
                std::string efxp = normalizeEfxPath((*it)[1].str());
                fxMaps[efxp].insert(mpMap);
            }
        }
    }

    // Scan MP map-specific impact CSV overrides: fx/maps/mp/<map>/*.csv
    for (const std::string& path : vfs.listPrefix("fx/maps/mp/")) {
        if (path.size() <= 15 || path.compare(path.size() - 4, 4, ".csv") != 0) continue;
        size_t slash = path.find('/', 11);
        if (slash == std::string::npos) continue;
        std::string mpMap = path.substr(11, slash - 11);
        auto raw = vfs.read(path);
        if (raw.empty()) continue;
        std::string text(reinterpret_cast<const char*>(raw.data()), raw.size());
        size_t lineStart = 0;
        while (lineStart < text.size()) {
            size_t lineEnd = text.find('\n', lineStart);
            if (lineEnd == std::string::npos) lineEnd = text.size();
            std::string line = text.substr(lineStart, lineEnd - lineStart);
            lineStart = lineEnd + 1;
            while (!line.empty() && (line.back() == '\r' || line.back() == ' ' || line.back() == '\t')) {
                line.pop_back();
            }
            size_t first = line.find_first_not_of(" \t");
            if (first == std::string::npos) continue;
            if (line[first] == '#' || (line[first] == '"' && first + 1 < line.size() && line[first + 1] == '#')) {
                continue;
            }
            size_t c1 = line.find(',', first);
            if (c1 == std::string::npos) continue;
            size_t c2 = line.find(',', c1 + 1);
            if (c2 == std::string::npos) continue;
            std::string eff = line.substr(c2 + 1);
            size_t c3 = eff.find(',');
            if (c3 != std::string::npos) eff.resize(c3);
            size_t s = eff.find_first_not_of(" \t\"");
            if (s == std::string::npos) continue;
            size_t e = eff.find_last_not_of(" \t\"");
            eff = eff.substr(s, e - s + 1);
            if (!eff.empty()) {
                fxMaps[normalizeEfxPath(eff)].insert(mpMap);
            }
        }
    }

    // Populate reverse parents, loop metadata, map refs, and recursive child-tree duration
    std::map<std::string, size_t> indexByPath;
    for (size_t i = 0; i < res.effects.size(); ++i) {
        indexByPath[res.effects[i].path] = i;
    }

    std::function<int(const std::string&, int)> computeTreeDuration =
        [&](const std::string& p, int depth) -> int {
        auto it = elemRefsByPath.find(p);
        if (it == elemRefsByPath.end()) return 0;
        int longest = 0;
        for (const auto& el : it->second) {
            int childDur = 0;
            if (depth + 1 < 6) {
                for (const auto& cp : el.childPaths) {
                    if (cp == p) continue;
                    childDur = std::max(childDur, computeTreeDuration(cp, depth + 1));
                }
            }
            longest = std::max(longest, el.selfSpanMs + childDur);
        }
        return longest;
    };

    for (auto& [k, s] : matSets) res.materialEffects[k].assign(s.begin(), s.end());
    for (auto& [k, s] : modelSets) res.modelEffects[k].assign(s.begin(), s.end());
    for (auto& [k, s] : parentSets) res.parentEffects[k].assign(s.begin(), s.end());

    for (auto& sum : res.effects) {
        sum.treeDurationMs = std::max(sum.estDurationMs, computeTreeDuration(sum.path, 0));

        auto pit = res.parentEffects.find(sum.path);
        if (pit != res.parentEffects.end()) {
            sum.parentNames.reserve(pit->second.size());
            for (const auto& pp : pit->second) {
                sum.parentNames.push_back(efxNameFromPath(pp));
            }
        }

        auto lit = fxLoopDelayMs.find(sum.path);
        if (lit != fxLoopDelayMs.end()) {
            sum.looping = true;
            sum.loopDelayMs = lit->second;
        }

        auto mit = fxMaps.find(sum.path);
        if (mit != fxMaps.end()) {
            sum.maps.assign(mit->second.begin(), mit->second.end());
        }
    }

    return res;
}
