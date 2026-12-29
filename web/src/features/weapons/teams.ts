export const TEAMS = [
  { id: 'american', label: 'American' },
  { id: 'british', label: 'British' },
  { id: 'russian', label: 'Russian' },
  { id: 'german', label: 'German' },
] as const;

/** What maps/mp/gametypes/_weapons.gsc of the game gives each team. */
const TEAM_WEAPONS: Record<(typeof TEAMS)[number]['id'], string> = {
  american:
    'frag_grenade_american smoke_grenade_american colt m1carbine m1garand thompson bar springfield greasegun shotgun',
  british:
    'frag_grenade_british smoke_grenade_british webley enfield sten bren enfield_scope m1garand thompson shotgun',
  russian:
    'frag_grenade_russian smoke_grenade_russian tt30 mosin_nagant svt40 pps42 ppsh mosin_nagant_sniper shotgun',
  german:
    'frag_grenade_german smoke_grenade_german luger kar98k g43 mp40 mp44 kar98k_sniper shotgun',
};

export function teamsOf(id: string): string[] {
  if (id === 'mp/binoculars_mp') return TEAMS.map((t) => t.id);
  return TEAMS.filter((t) =>
    TEAM_WEAPONS[t.id].split(' ').some((name) => id === `mp/${name}_mp`),
  ).map((t) => t.id);
}
