/** The names the game itself shows (localizedstrings/weapon.str), by weapon file. */
const NAMES: Record<string, string> = {
  bar_mp: 'BAR',
  binoculars_mp: 'Binoculars',
  bren_mp: 'Bren LMG',
  colt_mp: 'Colt .45',
  enfield_mp: 'Lee-Enfield',
  enfield_scope_mp: 'Scoped Lee-Enfield',
  frag_grenade_american_mp: 'M2 Frag Grenade',
  frag_grenade_british_mp: 'MK1 Frag Grenade',
  frag_grenade_german_mp: 'Stielhandgranate',
  frag_grenade_russian_mp: 'RGD-33 Stick Grenade',
  g43_mp: 'Gewehr 43',
  greasegun_mp: 'Grease Gun',
  kar98k_mp: 'Kar98k',
  kar98k_sniper_mp: 'Scoped Kar98k',
  luger_mp: 'Luger',
  m1carbine_mp: 'M1A1 Carbine',
  m1garand_mp: 'M1 Garand',
  mosin_nagant_mp: 'Mosin-Nagant',
  mosin_nagant_sniper_mp: 'Scoped Mosin-Nagant',
  mp40_mp: 'MP40',
  mp44_mp: 'MP44',
  panzerfaust_mp: 'Panzerfaust 60',
  panzerschreck_mp: 'Panzerschreck',
  pps42_mp: 'PPS42',
  ppsh_mp: 'PPSh',
  shotgun_mp: 'M1897 Trench Gun',
  smoke_grenade_american_mp: 'AN-M8 Smoke Grenade',
  smoke_grenade_british_mp: 'No.77 WP Smoke Grenade',
  smoke_grenade_german_mp: 'Nebelhandgranate',
  smoke_grenade_russian_mp: 'RGD-1 Smoke Grenade',
  springfield_mp: 'Springfield',
  sten_mp: 'Sten',
  svt40_mp: 'SVT40',
  thompson_mp: 'Thompson',
  tt30_mp: 'TT30',
  webley_mp: 'Webley',
};

export function weaponLabel(weapon: string): string {
  if (!weapon) return 'Unknown';
  const known = NAMES[weapon];
  if (known) return known;
  if (weapon.startsWith('mg42_')) return 'MG42';
  if (weapon.startsWith('30cal_')) return '.30 cal';
  return weapon
    .replace(/_mp$/, '')
    .replaceAll('_', ' ')
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export const isGrenade = (weapon: string) => /grenade/.test(weapon);
