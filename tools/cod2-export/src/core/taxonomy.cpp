#include "core/taxonomy.hpp"

#include <cctype>
#include <cstdio>
#include <regex>

namespace {

struct Rule {
    int index;
    std::regex rx;
};

std::string toLower(std::string s) {
    for (char& c : s) {
        c = static_cast<char>(std::tolower(static_cast<unsigned char>(c)));
    }
    return s;
}

std::string stripExt(std::string s) {
    auto endsWith = [&](const char* ext) {
        size_t len = std::char_traits<char>::length(ext);
        return s.size() > len && s.compare(s.size() - len, len, ext) == 0;
    };
    if (endsWith(".iwi")) s.resize(s.size() - 4);
    else if (endsWith(".efx")) s.resize(s.size() - 4);
    else if (endsWith(".d3dbsp")) s.resize(s.size() - 7);
    return s;
}

// Canonical 10-slot Texture Types (exact 1:1 parity with web/src/lib/taxonomy.ts).
const std::vector<std::string> kTexTypes = {
    "Color",
    "Normal",
    "Specular",
    "Detail",
    "Decal",
    "FX",
    "Water",
    "Sky / Cube",
    "HUD / UI",
    "Loadscreen / System",
};

// Canonical 10-slot Model Categories (exact 1:1 parity with web/src/lib/taxonomy.ts).
const std::vector<std::string> kModelCategories = {
    "Props",
    "Weapons",
    "Viewmodels",
    "Characters",
    "Heads & Helmets",
    "Vehicles",
    "Architecture",
    "Foliage",
    "Military & Gear",
    "FX / Gibs",
};

// Canonical 9-slot Unified Themes (exact 1:1 parity with web/src/lib/taxonomy.ts).
const std::vector<std::string> kThemes = {
    "",
    "Egypt / North Africa",
    "Normandy",
    "Caen",
    "Pointe du Hoc",
    "Hill 400",
    "Toujane",
    "Stalingrad / Moscow",
    "Rhine / Germany",
};

// Canonical 14-slot IWI Formats (exact 1:1 parity with web/src/lib/taxonomy.ts).
const std::vector<std::string> kIwiFormats = {
    "Unknown",
    "ARGB32",
    "RGB24",
    "A8L8",
    "L8",
    "A8",
    "Wavelet-RGBA",
    "Wavelet-RGB",
    "Wavelet-LA",
    "Wavelet-L",
    "Wavelet-A",
    "DXT1",
    "DXT3",
    "DXT5",
};

const std::vector<Rule>& themeRules() {
    static const std::vector<Rule> rules = {
        {1, std::regex(R"((^egypt|_egypt|elalamein|el_alamein|matmata|libya|tunisia|northafrica|_africa|africa_|desert|_dak\b|dak_|dak1|eldaba))",
                       std::regex::ECMAScript | std::regex::icase)},
        {3, std::regex(R"((^caen|_caen))", std::regex::ECMAScript | std::regex::icase)},
        {4, std::regex(R"((^duhoc|_duhoc|pointe))", std::regex::ECMAScript | std::regex::icase)},
        {5, std::regex(R"((^hill400|_hill400|bergstein))", std::regex::ECMAScript | std::regex::icase)},
        {6, std::regex(R"((^toujane|_toujane))", std::regex::ECMAScript | std::regex::icase)},
        {7, std::regex(R"((^stalingrad|_stalingrad|^moscow|_moscow|_winter|winter_|_snow\b|snow_|russian|leningrad))",
                       std::regex::ECMAScript | std::regex::icase)},
        {8, std::regex(R"((_rhine|rhine_|germany|german_town|silotown))",
                       std::regex::ECMAScript | std::regex::icase)},
        {2, std::regex(R"((_normandy|normandy_|newviller|coreviller|gully|_french|french_|carentan|burgundy|dawnville|brecourt|st_mere|villers))",
                       std::regex::ECMAScript | std::regex::icase)},
    };
    return rules;
}

const std::vector<Rule>& texTypeRules() {
    static const std::vector<Rule> rules = {
        {9, std::regex(R"((^\$|loadscreen|slideshow|^background|_background|^lsm_|^plan_|mainmenu|mappic|^menu_|_menu\b|briefing|missionpic))",
                       std::regex::ECMAScript | std::regex::icase)},
        {7, std::regex(R"((^sky_|_sky\b|skybox|_skybox|cubemap))",
                       std::regex::ECMAScript | std::regex::icase)},
        {6, std::regex(R"((^water|_water\b|water_))",
                       std::regex::ECMAScript | std::regex::icase)},
        {1, std::regex(R"((-gggr|_nml\b|_ddn\b|normalmap|_normal\b|_bump\b))",
                       std::regex::ECMAScript | std::regex::icase)},
        {2, std::regex(R"((^~|-rgb&|(_spec|_cosine|_gloss)(\b|_|$)))",
                       std::regex::ECMAScript | std::regex::icase)},
        {8, std::regex(R"((^hud|_hud|headicon|hudicon|objpoint|objective|compass|^rank_|_rank\b|crosshair|reticle|killicons?|_icon\b|ammoicon|scope_))",
                       std::regex::ECMAScript | std::regex::icase)},
        {5, std::regex(R"((^fx_|^gfx_|_fx\b|smoke|spark|muzzle|fireball|explosion|flame|ember|cloud_))",
                       std::regex::ECMAScript | std::regex::icase)},
        {4, std::regex(R"((decal|blood|bullethole|scorch|crack|graffiti|poster|sign_))",
                       std::regex::ECMAScript | std::regex::icase)},
        {3, std::regex(R"((_dtl\b|detail_|_detail\b))",
                       std::regex::ECMAScript | std::regex::icase)},
    };
    return rules;
}

const std::vector<Rule>& modelCategoryRules() {
    static const std::vector<Rule> rules = {
        {2, std::regex(R"((^viewmodel|viewhands|_vm(\b|_|$)))",
                       std::regex::ECMAScript | std::regex::icase)},
        {5, std::regex(R"((^vehicle_|_vehicle|truck|tank|jeep|kubel|halftrack|tiger|panzer|sherman|crusader|t34|spitfire|stuka|plane|aircraft|boat|higgins|landingcraft|train|locomotive|wagon|armoredcar|sdkfz|horch|opel|willys|stuart|cromwell|matilda|churchill|motorcycle|bicycle|ambulance|staffcar|flakpanzer|artillery|howitzer|flak88))",
                       std::regex::ECMAScript | std::regex::icase)},
        {1, std::regex(R"((^weapon_|_weapon|grenade|rifle|pistol|kar98|mp40|mp44|thompson|garand|enfield|sten|bren|ppsh|pps42|mosin|springfield|luger|colt|webley|tt30|shotgun|bar_|mg42|mg34|bazooka|panzerschreck|panzerfaust|mortar|binocular|ammo_box|shell_casing))",
                       std::regex::ECMAScript | std::regex::icase)},
        {4, std::regex(R"((^head_|^mp_head|helmet|hat_|beret|cap_|ushanka|goggles))",
                       std::regex::ECMAScript | std::regex::icase)},
        {3, std::regex(R"((^character_|^body_|^mp_body|soldier|german_|american_|british_|russian_|airborne|paratrooper))",
                       std::regex::ECMAScript | std::regex::icase)},
        {7, std::regex(R"((^tree|_tree|bush|shrub|foliage|grass|palm|pine|oak|birch|hedge|vine|fern|plant_|weed))",
                       std::regex::ECMAScript | std::regex::icase)},
        {9, std::regex(R"((^fx_|_fx(\b|_|$)|^gib_|_gib|shellcasing|muzzle|debris|chunk|splinter|rubble_piece))",
                       std::regex::ECMAScript | std::regex::icase)},
        {8, std::regex(R"((sandbag|barbedwire|ammo|crate|radio|fieldphone|tent|bunker_gear|crate_military|fueldrum|jerrycan|mine_|tripwire|canteen|pack_|backpack|equipment))",
                       std::regex::ECMAScript | std::regex::icase)},
        {6, std::regex(R"((^door|_door|window|wall|roof|arch|bridge|fence|gate|stair|bunker|building|pillar|column|balcony|railing|chimney|shutter|beam|girder|streetlamp|lamppost|signpost))",
                       std::regex::ECMAScript | std::regex::icase)},
    };
    return rules;
}

} // namespace

const std::vector<std::string>& textureTypeNames() { return kTexTypes; }
const std::vector<std::string>& modelCategoryNames() { return kModelCategories; }
const std::vector<std::string>& themeNames() { return kThemes; }
const std::vector<std::string>& iwiFormatNames() { return kIwiFormats; }

std::string prettifyAssetId(const std::string& raw) {
    std::string n = stripExt(toLower(raw));
    while (!n.empty() && (n[0] == '~' || n[0] == '$')) n.erase(n.begin());
    std::string collapsed;
    collapsed.reserve(n.size());
    bool prevSpace = false;
    for (char c : n) {
        if (c == '_' || c == '-') {
            if (!collapsed.empty() && !prevSpace) {
                collapsed.push_back(' ');
                prevSpace = true;
            }
        } else {
            collapsed.push_back(c);
            prevSpace = (c == ' ');
        }
    }
    while (!collapsed.empty() && collapsed.back() == ' ') collapsed.pop_back();
    if (collapsed.empty()) return raw;

    bool bow = true;
    for (char& c : collapsed) {
        if (c == ' ') {
            bow = true;
        } else if (bow) {
            c = static_cast<char>(std::toupper(static_cast<unsigned char>(c)));
            bow = false;
        }
    }
    return collapsed;
}

std::string sanitizeFilename(const std::string& id) {
    std::string out;
    out.reserve(id.size() + 8);
    for (unsigned char c : id) {
        if ((c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') ||
            (c >= '0' && c <= '9') || c == '_' || c == '-' || c == '.') {
            out.push_back(static_cast<char>(c));
        } else {
            char buf[8];
            std::snprintf(buf, sizeof(buf), "_%02x", c);
            out += buf;
        }
    }
    return out.empty() ? "unnamed" : out;
}

int classifyTheme(const std::string& rawName) {
    std::string clean = stripExt(toLower(rawName));
    for (const auto& rule : themeRules()) {
        if (std::regex_search(clean, rule.rx)) return rule.index;
    }
    return 0;
}

TexClassification classifyTexture(
    const std::string& rawName,
    bool isCubemap,
    const std::vector<std::pair<std::string, std::string>>& matSlots) {
    std::string clean = stripExt(toLower(rawName));
    TexClassification out;
    out.typeIndex = 0;

    bool hasColor = false;
    bool hasNormal = false;
    bool hasSpec = false;
    bool hasDetail = false;
    bool hasCube = false;
    for (const auto& [mat, slot] : matSlots) {
        (void)mat;
        if (slot == "colorMap") hasColor = true;
        else if (slot == "normalMap") hasNormal = true;
        else if (slot == "specularMap") hasSpec = true;
        else if (slot == "detailMap") hasDetail = true;
        else if (slot == "cubicEnvMap") hasCube = true;
    }

    if (!clean.empty() && clean[0] == '$') {
        out.typeIndex = 9;
    } else if (isCubemap || hasCube) {
        out.typeIndex = 7;
    } else if (hasNormal && !hasColor) {
        out.typeIndex = 1;
    } else if (hasSpec && !hasColor) {
        out.typeIndex = 2;
    } else if (hasDetail && !hasColor) {
        out.typeIndex = 3;
    } else {
        for (const auto& rule : texTypeRules()) {
            if (hasColor && (rule.index == 1 || rule.index == 2)) continue;
            if (std::regex_search(clean, rule.rx)) {
                out.typeIndex = rule.index;
                break;
            }
        }
    }

    out.themeIndex = classifyTheme(clean);
    out.pretty = prettifyAssetId(rawName);
    return out;
}

ModelClassification classifyModel(const std::string& rawName, int boneCount, bool skinned) {
    std::string clean = toLower(rawName);
    ModelClassification out;
    out.categoryIndex = 0;
    for (const auto& rule : modelCategoryRules()) {
        if (std::regex_search(clean, rule.rx)) {
            out.categoryIndex = rule.index;
            break;
        }
    }
    if (out.categoryIndex == 0 && skinned && boneCount >= 20) {
        out.categoryIndex = 3;
    }
    out.themeIndex = classifyTheme(clean);
    out.pretty = prettifyAssetId(rawName);
    return out;
}
