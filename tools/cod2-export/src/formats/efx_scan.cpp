#include "formats/efx_scan.hpp"

#include <algorithm>
#include <cctype>
#include <cmath>
#include <cstdlib>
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

struct EfxLexer {
    const uint8_t* ptr = nullptr;
    size_t len = 0;
    size_t pos = 0;

    void skipWsAndComments() {
        while (pos < len) {
            unsigned char c = ptr[pos];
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
                while (pos + 1 < len && !(ptr[pos] == '*' && ptr[pos + 1] == '/')) ++pos;
                if (pos + 1 < len) pos += 2;
                continue;
            }
            break;
        }
    }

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

            int maxDelay = 0;
            int maxLife = 0;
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
                        if (!v.empty()) children.insert(normalizeEfxPath(v));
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
        }

        sum.materials.assign(mats.begin(), mats.end());
        sum.models.assign(models.begin(), models.end());
        sum.children.assign(children.begin(), children.end());

        for (const auto& m : sum.materials) matSets[m].insert(sum.name);
        for (const auto& m : sum.models) modelSets[m].insert(sum.name);
        for (const auto& c : sum.children) parentSets[c].insert(sum.path);

        res.effects.push_back(std::move(sum));
    }

    for (auto& [k, s] : matSets) res.materialEffects[k].assign(s.begin(), s.end());
    for (auto& [k, s] : modelSets) res.modelEffects[k].assign(s.begin(), s.end());
    for (auto& [k, s] : parentSets) res.parentEffects[k].assign(s.begin(), s.end());
    return res;
}
