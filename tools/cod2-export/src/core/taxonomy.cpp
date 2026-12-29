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

// Canonical 10-slot Effect Categories (exact 1:1 parity with web/src/lib/taxonomy.ts).
const std::vector<std::string> kEffectCategories = {
    "Explosions",
    "Impacts",
    "Fire",
    "Smoke",
    "Dust & Weather",
    "Muzzle & Weapons",
    "Props & Debris",
    "Distortion",
    "Ambient & Water",
    "Misc",
};

// Canonical 12-slot EFX Element Types (exact bit-order parity with efx_scan.cpp and @cod2-web/formats).
const std::vector<std::string> kEffectElementTypes = {
    "Particle",
    "Line",
    "Tail",
    "Cylinder",
    "Emitter",
    "Decal",
    "OrientedParticle",
    "FxRunner",
    "Light",
    "CameraShake",
    "Flash",
    "Cloud",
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
        {1, std::regex(R"((^egypt|_egypt|alamein|matmata|libya|tunisia|northafrica|afrca|africa|desert|moroccan|_dak\b|dak_|dak1|eldaba))",
                       std::regex::ECMAScript | std::regex::icase)},
        {3, std::regex(R"((^caen|_caen))", std::regex::ECMAScript | std::regex::icase)},
        {4, std::regex(R"((^duhoc|_duhoc|pointe))", std::regex::ECMAScript | std::regex::icase)},
        {5, std::regex(R"((^hill400|_hill400|bergstein))", std::regex::ECMAScript | std::regex::icase)},
        {6, std::regex(R"((^toujane|_toujane))", std::regex::ECMAScript | std::regex::icase)},
        {7, std::regex(R"((^stalingrad|_stalingrad|^moscow|_moscow|_winter|winter_|snow|russian|soviet|leningrad))",
                       std::regex::ECMAScript | std::regex::icase)},
        {8, std::regex(R"((_rhine|rhine_|germany|german_town|silotown))",
                       std::regex::ECMAScript | std::regex::icase)},
        {2, std::regex(R"((normandy|newviller|coreviller|gully|beltot|french|carentan|burgundy|dawnville|brecourt|st_mere|villers))",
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
        {0, std::regex(R"(^furniture_)", std::regex::ECMAScript | std::regex::icase)},
        {2, std::regex(R"((^(viewmodel|viewhands)|(_viewmodel|_vm)(\b|_|$)))",
                       std::regex::ECMAScript | std::regex::icase)},
        {4, std::regex(R"((^(head_|mp_head|helmet|mannequin_head|hat_|beret|cap_|ushanka)|(_helmet|_hat|_beret|_goggles)(\b|_|$)))",
                       std::regex::ECMAScript | std::regex::icase)},
        {3, std::regex(R"((^(character_|playerbody_|body_|mp_body)|(^|_)soldier|paratrooper|airborne))",
                       std::regex::ECMAScript | std::regex::icase)},
        {7, std::regex(R"((^(tree|brush_|grasstuft)|(_tree|_bush|_shrub|foliage|grass|palm|pine|oak|birch|hedge|vine|fern|plant_|weed|snowbush)))",
                       std::regex::ECMAScript | std::regex::icase)},
        {9, std::regex(R"((^(fx$|fx_|gib_)|(_fx|_gib)(\b|_|$)|debris|rubble|shard|splinter|_piece\d*$|shellcasing|muzzle))",
                       std::regex::ECMAScript | std::regex::icase)},
        {8, std::regex(R"((^(military_|mp_tntbomb|health_|sign_minefield|prop_flag_)|sandbag|barbedwire|dragonstooth|tntbomb|ammo|crate|radio|fieldphone|headset|microphone|tent|fueldrum|jerrycan|mine_|tripwire|canteen|backpack|pack_|equipment|grenade_bag))",
                       std::regex::ECMAScript | std::regex::icase)},
        {1, std::regex(R"((^(weapon_|defaultweapon$|projectile_|prop_mortar|moscow_gun_positioin)|(_weapon|_shell)(\b|_|$)|grenade|rifle|pistol|kar98|mp40|mp44|thompson|garand|enfield|sten|bren|ppsh|pps42|pps43|mosin|springfield|luger|colt|webley|tt30|tokarev|shotgun|trenchgun|mg42|mg34|bazooka|panzerschreck|panzerfaust|mortar|binocular))",
                       std::regex::ECMAScript | std::regex::icase)},
        {5, std::regex(R"((^(vehicle_|civiliancar_|artillery_|haycart|backdrop_.*destroyer)|_vehicle|truck|tank|jeep|kubel|halftrack|tiger|panzer|sherman|crusader|t34|spitfire|stuka|plane|aircraft|boat|destroyer|higgins|landingcraft|train|locomotive|wagon|armoredcar|sdkfz|horch|opel|willys|stuart|cromwell|matilda|churchill|motorcycle|bicycle|ambulance|staffcar|flakpanzer|flak88|flakveirling|flakvierling|artillery|howitzer|fuelcar|graincar|trollycar|trolleycar))",
                       std::regex::ECMAScript | std::regex::icase)},
        {6, std::regex(R"((^(door|window|wall|bunker|dome_|trenchframe|powerpole|awning_|railpipe|silo\d)|(_door|_window|_wall|_roof|_arch|_bridge|_fence|_gate|_stair|_bunker|churchdome|pipetower|trolleypole|lightpost|streetlamp|lamppost|signpost|balcony|railing|chimney|pillar|column)))",
                       std::regex::ECMAScript | std::regex::icase)},
    };
    return rules;
}

const std::vector<Rule>& effectCategoryRules() {
    static const std::vector<Rule> rules = {
        {7, std::regex(R"((^distortion/|heat|shimmer|refract))",
                       std::regex::ECMAScript | std::regex::icase)},
        {0, std::regex(R"((^(explosions|cannon)/|explosion|grenadeexp|artillery|mortar|flak88|bomb_|shockwave))",
                       std::regex::ECMAScript | std::regex::icase)},
        {1, std::regex(R"((^impacts/|_impact\b|bullethit|flesh_hit|metal_hit|spark_impact))",
                       std::regex::ECMAScript | std::regex::icase)},
        {2, std::regex(R"((^fire/|flame|ember|burning|torch|candle|oil_fire|fireball))",
                       std::regex::ECMAScript | std::regex::icase)},
        {3, std::regex(R"((^smoke/|smokebank|fogbank|smoke_|_smoke\b|steam|cold_breath))",
                       std::regex::ECMAScript | std::regex::icase)},
        {4, std::regex(R"((^dust/|snow|rain|wind|trenchdust|sandstorm|ash_|leaf_|weather))",
                       std::regex::ECMAScript | std::regex::icase)},
        {5, std::regex(R"((^(muzzleflashes|shellejects)/|muzzle|tracer|shelleject|brass|flare))",
                       std::regex::ECMAScript | std::regex::icase)},
        {6, std::regex(R"((^props/|debris|splinter|rubble|gib_|glass_shatter|wood_break))",
                       std::regex::ECMAScript | std::regex::icase)},
        {8, std::regex(R"((water|splash|froth|spray|waterfall|river|bubble|drip|boat_|wave|ocean))",
                       std::regex::ECMAScript | std::regex::icase)},
    };
    return rules;
}

} // namespace

const std::vector<std::string>& textureTypeNames() { return kTexTypes; }
const std::vector<std::string>& modelCategoryNames() { return kModelCategories; }
const std::vector<std::string>& effectCategoryNames() { return kEffectCategories; }
const std::vector<std::string>& effectElementTypeNames() { return kEffectElementTypes; }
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

EffectClassification classifyEffect(const std::string& rawName) {
    std::string clean = stripExt(toLower(rawName));
    if (clean.rfind("fx/", 0) == 0) clean = clean.substr(3);
    EffectClassification out;
    out.categoryIndex = 9; // Misc
    for (const auto& rule : effectCategoryRules()) {
        if (std::regex_search(clean, rule.rx)) {
            out.categoryIndex = rule.index;
            break;
        }
    }
    out.themeIndex = classifyTheme(clean);
    size_t slash = clean.rfind('/');
    std::string base = (slash == std::string::npos) ? clean : clean.substr(slash + 1);
    out.pretty = prettifyAssetId(base);
    return out;
}
