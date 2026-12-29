/** How the engine reads a value. The names from `type` on are lists of fixed words. */
export type FieldKind =
  | 'text'
  | 'int'
  | 'float'
  | 'time'
  | 'yesno'
  | 'type'
  | 'class'
  | 'slot'
  | 'stance'
  | 'offhand'
  | 'explosion'
  | 'reticle'
  | 'anim';

export interface FieldDef {
  readonly name: string;
  readonly kind: FieldKind;
  /** Only where the engine source shows what the field does. */
  readonly help: string;
  readonly group: string;
}

/** The words the engine knows, from its own tables. Any other word stops the server. */
export const WORDS: Partial<Record<FieldKind, readonly string[]>> = {
  type: ['bullet', 'grenade', 'projectile', 'binoculars'],
  class: [
    'rifle',
    'mg',
    'smg',
    'spread',
    'pistol',
    'grenade',
    'rocketlauncher',
    'turret',
    'non-player',
    'item',
  ],
  slot: ['none', 'primary', 'primaryb'],
  stance: ['stand', 'duck', 'prone'],
  offhand: ['None', 'Frag Grenade', 'Smoke Grenade'],
  explosion: ['grenade', 'rocket', 'none'],
  reticle: ['none', 'crosshair', 'FG42', 'Springfield', 'binoculars'],
};

export const HIT_LOCATIONS: readonly { readonly field: string; readonly label: string }[] = [
  { field: 'locHelmet', label: 'Helmet' },
  { field: 'locHead', label: 'Head' },
  { field: 'locNeck', label: 'Neck' },
  { field: 'locTorsoUpper', label: 'Upper body' },
  { field: 'locTorsoLower', label: 'Lower body' },
  { field: 'locRightArmUpper', label: 'Right upper arm' },
  { field: 'locLeftArmUpper', label: 'Left upper arm' },
  { field: 'locRightArmLower', label: 'Right lower arm' },
  { field: 'locLeftArmLower', label: 'Left lower arm' },
  { field: 'locRightHand', label: 'Right hand' },
  { field: 'locLeftHand', label: 'Left hand' },
  { field: 'locRightLegUpper', label: 'Right upper leg' },
  { field: 'locLeftLegUpper', label: 'Left upper leg' },
  { field: 'locRightLegLower', label: 'Right lower leg' },
  { field: 'locLeftLegLower', label: 'Left lower leg' },
  { field: 'locRightFoot', label: 'Right foot' },
  { field: 'locLeftFoot', label: 'Left foot' },
  { field: 'locGun', label: 'Gun' },
  { field: 'locNone', label: 'No location' },
];

const SURFACES =
  'Default Bark Brick Carpet Cloth Concrete Dirt Flesh Foliage Glass Grass Gravel Ice Metal Mud Paper Plaster Rock Sand Snow Water Wood Asphalt'.split(
    ' ',
  );

/** The name, the kind, then what it does. Order and kinds follow weaponDefFields of the engine. */
const TABLE: readonly (readonly [group: string, lines: string])[] = [
  [
    'General',
    `displayName text Name of the weapon, a key of the localized strings
weaponType type Bullet, grenade, rocket or binoculars: how it fires
weaponClass class Kind of weapon. turret can only stand on the map, turret and non-player can not be given to a player
weaponSlot slot Where it is carried. Both primary slots take a primary weapon, none needs no slot
slotStackable yesno Must be the same on a weapon and its altWeapon
offhandClass offhand Set for grenades that are thrown while another weapon is held
altWeapon text Second mode of this weapon. It must use the same weaponSlot and slotStackable
playerAnimType anim How the player holds it, one of the names in mp/playeranimtypes.txt
overlayName text
modeName text Shown after the name on the screen, a key of the localized strings`,
  ],
  [
    'Damage',
    `damage int Damage of a hit up to maxDamageRange, before the hit location. Also the damage of a direct hit with a grenade or rocket
minDamage int Damage from minDamageRange on. In between it falls in a straight line
maxDamageRange float Full damage up to this distance. 0 means no limit
minDamageRange float Smallest damage from this distance on. Pellets of the spread class stop here. 0 means no limit
meleeDamage int Damage of a melee hit, 0 to 4 more by chance. 0 turns melee damage off
shotCount int Pellets of one shot, only for the spread class
rifleBullet yesno The bullet goes on through players, with half the damage for each one it passed
armorPiercing yesno Marks the damage as armor piercing
playerDamage int Singleplayer: damage of a turret to the player, instead of damage
minPlayerDamage int Singleplayer: the same, instead of minDamage`,
  ],
  [
    'Hit locations',
    HIT_LOCATIONS.map(
      (l) =>
        `${l.field} float Damage is multiplied by this on a hit there. Used by bullet weapons only: ${l.label.toLowerCase()}`,
    ).join('\n'),
  ],
  [
    'Firing',
    `fireTime time Time of one shot
rechamberTime time Time of working the bolt after a shot
rechamberBoltTime time When the shell comes out while the bolt is worked
boltAction yesno The bolt must be worked after every shot
semiAuto yesno One shot for every press of the button
fireDelay time Wait between the press and the shot
adsFire yesno Fires only when fully aimed. The shot waits until then
holdFireTime time A grenade is held at least this long
fuseTime time A grenade explodes this long after the throw begins
cookOffHold yesno The fuse burns while the grenade is held
meleeTime time Time of a whole melee
meleeDelay time Time until the melee hits`,
  ],
  [
    'Ammo and reload',
    `ammoName text Weapons with the same ammoName share the spare ammo
maxAmmo int Most spare ammo. Weapons with the same ammoName must have the same number
startAmmo int Ammo given with the weapon
clipName text Weapons with the same clipName share the clip
clipSize int Rounds in a clip. Weapons with the same clipName must have the same number
clipOnly yesno All ammo is in the clip. The weapon is gone when it is empty
sharedAmmoCapName text Weapons with the same name share the limit sharedAmmoCap
sharedAmmoCap int Most ammo of all weapons with this sharedAmmoCapName together
dropAmmoMin int Least ammo in a dropped weapon
dropAmmoMax int Most ammo in a dropped weapon
reloadTime time Reload with rounds left in the clip. With segmentedReload the time of one step
reloadEmptyTime time Reload of an empty clip. Only used by bullet weapons
reloadAddTime time When the rounds are in, if that is before the reload ends
segmentedReload yesno Loads in steps. Firing stops the reload
reloadAmmoAdd int Rounds of one step. 0 fills the clip
reloadStartTime time Time before the first step
reloadStartAdd int Rounds that go in before the first step
reloadStartAddTime time When those rounds go in
reloadEndTime time Time after the last step
noPartialReload yesno Reloads only an empty clip, or when at least reloadAmmoAdd rounds are missing`,
  ],
  [
    'Aiming',
    `aimDownSight yesno The weapon can be aimed
adsTransInTime time Time to aim. 0 means 0.3 seconds
adsTransOutTime time Time to stop aiming. 0 means 0.5 seconds
rechamberWhileAds yesno Stays aimed while the bolt is worked
adsReloadTransTime time Aiming can start again this long before a reload ends
adsZoomFov float Field of view when fully aimed
adsZoomInFrac float Part of the aiming time in which the view zooms in
adsZoomOutFrac float Part of the time to stop aiming in which the view zooms out
adsOverlayReticle reticle Lines of the scope. Any but none also allows holding the breath
adsOverlayShader text Material of the scope picture. It is mirrored to all four quarters, or drawn once when the size is more than 320 or 240
adsOverlayWidth float Width of that picture on a screen of 640 by 480
adsOverlayHeight float Height of that picture on a screen of 640 by 480
adsAimPitch float Degrees the gun turns up or down when aimed
adsBobFactor float How much the aimed gun swings while walking
adsViewBobMult float How much the aimed view swings while walking
adsCrosshairInFrac float Part of the aiming time in which the crosshair moves to the aimed place
adsCrosshairOutFrac float Part of the time to stop aiming in which it moves back
adsViewErrorMin float With a scope the view jumps to the side once when aiming. Smallest jump in degrees
adsViewErrorMax float Largest jump in degrees. 0 means no jump`,
  ],
  [
    'Spread',
    `adsSpread float Spread in degrees when fully aimed
hipSpreadStandMin float Smallest spread in degrees, standing
hipSpreadDuckedMin float Smallest spread in degrees, crouched
hipSpreadProneMin float Smallest spread in degrees, lying
hipSpreadMax float Largest spread in degrees, standing
hipSpreadDuckedMax float Largest spread in degrees, crouched
hipSpreadProneMax float Largest spread in degrees, lying
hipSpreadDecayRate float How fast the spread gets small again. 1 takes one second from largest to smallest. 0 keeps it at the smallest
hipSpreadDuckedDecay float The decay rate is multiplied by this when crouched
hipSpreadProneDecay float The decay rate is multiplied by this when lying
hipSpreadFireAdd float Part of the way to the largest spread that one shot adds, not when fully aimed
hipSpreadTurnAdd float Spread added by turning the view
hipSpreadMoveAdd float Spread added by moving
hipReticleSidePos float Moves the four crosshair lines to the middle by this part of their size
aiSpread float Singleplayer: spread in degrees with a soldier at the turret, if the map does not say`,
  ],
  [
    'Movement',
    `moveSpeedScale float Speed of the player is multiplied by this. 0 changes nothing
raiseTime time Time to take the weapon out
dropTime time Time to put the weapon away
altRaiseTime time Time to take it out when switching to or from its altWeapon
altDropTime time Time to put it away when switching to its altWeapon
quickRaiseTime time Time to take it out again after a grenade
quickDropTime time Time to put it away for a grenade`,
  ],
  [
    'Explosion and rocket',
    `explosionRadius int No damage from this distance on
explosionInnerDamage int Damage at the center. 0 turns the damage off
explosionOuterDamage int Damage at the edge of the radius
projExplosionType explosion Kind of explosion
projExplosionEffect text Effect of the explosion
projExplosionSound text Sound of the explosion
projImpactExplode yesno Singleplayer: explodes when it hits something. If not it bounces off
projectileModel text Model that flies
projectileSpeed int Speed forward, in units a second
projectileSpeedUp int Extra speed upwards of a thrown grenade
destabilizeDistance int A rocket flies straight for this distance
destabilizationAngleMax float After that it turns by up to this many degrees at a time
destabilizationBaseTime float Seconds between the first turns
destabilizationTimeReductionRatio float The time between turns is multiplied by this every time
projTrailEffect text Effect behind the flying projectile
projectileDLight int Size of the light around the flying projectile. The game does not read its colors, projectileRed, Green and Blue
projectileRed float
projectileGreen float
projectileBlue float`,
  ],
  [
    'Kick',
    ['ads', 'hip']
      .map((p) => {
        const when = p === 'ads' ? 'when aimed' : 'from the hip';
        return `${p}ViewKickPitchMin float The view is kicked up or down by a random value from this, ${when}
${p}ViewKickPitchMax float ... to this, ${when}
${p}ViewKickYawMin float The view is kicked sideways by a random value from this, ${when}
${p}ViewKickYawMax float ... to this, ${when}
${p}ViewKickCenterSpeed float How fast the kicked view is pulled back, ${when}
${p}GunKickPitchMin float The gun is kicked up or down by a random value from this, ${when}
${p}GunKickPitchMax float ... to this, ${when}
${p}GunKickYawMin float The gun is kicked sideways by a random value from this, ${when}
${p}GunKickYawMax float ... to this, ${when}
${p}GunKickReducedKickBullets int The kick is reduced for this many shots, ${when}
${p}GunKickReducedKickPercent float The reduced kick, in percent of the full one, ${when}
${p}GunKickAccel float How fast the gun is pulled back to the middle, ${when}
${p}GunKickSpeedMax float Top speed of the kicked gun, ${when}
${p}GunKickSpeedDecay float How fast the kicked gun slows down, ${when}
${p}GunKickStaticDecay float Slows the kicked gun by the same amount all the time, ${when}`;
      })
      .concat(
        `gunMaxPitch float Most degrees the kick turns the gun up or down
gunMaxYaw float Most degrees the kick turns the gun sideways`,
      )
      .join('\n'),
  ],
  [
    'Idle and sway',
    `hipIdleAmount float How far the gun moves by itself. 0 means 80 for a weapon that can not be aimed
hipIdleSpeed float How fast it moves by itself
adsIdleAmount float The same when aimed
adsIdleSpeed float The same when aimed
idleCrouchFactor float That movement is multiplied by this when crouched
idleProneFactor float That movement is multiplied by this when lying
${['', 'ads']
  .map((p) => {
    const n = (s: string) => (p ? `adsS${s.slice(1)}` : s);
    const when = p ? ', when aimed' : '';
    return `${n('swayMaxAngle')} float Most degrees the gun falls behind when the view turns${when}
${n('swayLerpSpeed')} float How fast it catches up${when}
${n('swayPitchScale')} float How much it tilts up and down${when}
${n('swayYawScale')} float How much it turns sideways${when}
${n('swayHorizScale')} float How much it moves sideways${when}
${n('swayVertScale')} float How much it moves up and down${when}`;
  })
  .join('\n')}
swayShellShockScale float The sway is multiplied by this while the player is shell shocked`,
  ],
  [
    'Gun position',
    `${['stand', 'ducked', 'prone']
      .map((s) => {
        const when = { stand: 'standing', ducked: 'crouched', prone: 'lying' }[s];
        const ofs =
          s === 'stand'
            ? ''
            : `${s}OfsF float The gun is this far forward, ${when}
${s}OfsR float The gun is this far to the left, ${when}
${s}OfsU float The gun is this far up, ${when}
`;
        return `${ofs}${s}MoveF float The gun goes forward by this while moving, ${when}
${s}MoveR float The gun goes to the left by this while moving, ${when}
${s}MoveU float The gun goes up by this while moving, ${when}
${s}RotP float Degrees the gun tilts up or down while moving, ${when}
${s}RotY float Degrees the gun turns sideways while moving, ${when}
${s}RotR float Degrees the gun rolls while moving, ${when}
${s}MoveMinSpeed float The gun starts to move above this speed, ${when}
${s}RotMinSpeed float The gun starts to turn above this speed, ${when}`;
      })
      .join('\n')}
posMoveRate float How fast the gun moves to that place
posProneMoveRate float How fast the gun moves to that place when lying
posRotRate float How fast the gun turns to that angle
posProneRotRate float How fast the gun turns to that angle when lying`,
  ],
  [
    'Turret',
    `leftArc float Degrees it turns to the left, if the map does not say
rightArc float Degrees it turns to the right, if the map does not say
topArc float Degrees it turns up, if the map does not say
bottomArc float Degrees it turns down, if the map does not say
maxVertTurnSpeed float Fastest turn up or down, in degrees a second
maxHorTurnSpeed float Fastest turn sideways, in degrees a second
minVertTurnSpeed float Singleplayer: slowest turn up or down, in degrees a second
minHorTurnSpeed float Singleplayer: slowest turn sideways, in degrees a second
stance stance How the player stands at it
playerSpread float Spread in degrees with a player at it
animHorRotateInc float Steps in which the player moves around it
useHintString text Text shown to a player who can use it
dropHintString text Text shown to the player at it
script text Singleplayer: script with the animations of a soldier at the turret
pitchConvergenceTime float Singleplayer: seconds a soldier needs to aim the turret up or down, if the map does not say
yawConvergenceTime float Singleplayer: seconds a soldier needs to aim the turret sideways, if the map does not say
suppressionTime float Singleplayer: seconds a soldier at the turret still fires at an enemy out of sight, if the map does not say
maxRange float Singleplayer: a soldier at the turret fires no farther than this. 0 means no limit
playerPositionDist float
horizViewJitter float Most degrees the view shakes sideways while the player fires the turret
vertViewJitter float Most degrees the view shakes up and down while the player fires the turret`,
  ],
  [
    'AI and aim help',
    `enemyCrosshairRange float Looking at an enemy closer than this counts as seeing it. Not more than 15000
aiVsAiAccuracyGraph text File in accuracy/aivsai. The weapon does not load without it
aiVsPlayerAccuracyGraph text File in accuracy/aivsplayer. The weapon does not load without it
accuracy float Singleplayer: how well a soldier aims the turret, 0 to 1, if the map does not say
fightDist float Singleplayer: what weaponFightDist() gives to scripts
maxDist float Singleplayer: what weaponMaxDist() gives to scripts
autoAimRange float
slowdownAimRange float
slowdownAimRangeAds float
lockonAimRange float
lockonAimRangeAds float`,
  ],
  [
    'Models and pictures',
    `gunModel text Model in the hands of the player
handModel text Model of the hands
worldModel text Model others see, and the one on the ground
hudIcon text Material of the grenade picture on the screen, and of the hint to pick the weapon up
modeIcon text Material for the weapon mode on the screen
killIcon text Material in the list of kills. Empty shows killicondied
wideListIcon yesno The hint to pick it up is drawn twice as wide
wideKillIcon yesno The picture in the list of kills is drawn twice as wide
flipKillIcon yesno The picture in the list of kills is mirrored
reticleCenter text Material in the middle of the crosshair
reticleCenterSize int Its size on a screen of 640 by 480
reticleSide text Material of the four crosshair lines
reticleSideSize int Their size on a screen of 640 by 480
reticleMinOfs int The lines are never closer to the middle than this
viewFlashEffect text Effect at the muzzle, for the player who fires
worldFlashEffect text Effect at the muzzle, for everyone else
shellEjectEffect text Effect of the shell that comes out
lastShotEjectEffect text The same for the last shot of a clip. Empty means shellEjectEffect`,
  ],
  [
    'Animations',
    'idle emptyIdle fire holdFire lastShot rechamber melee reload reloadEmpty reloadStart reloadEnd raise drop altRaise altDrop quickRaise quickDrop adsFire adsLastShot adsRechamber adsUp adsDown'
      .split(' ')
      .map((a) => `${a}Anim text`)
      .join('\n'),
  ],
  [
    'Sounds and rumble',
    `pickupSound text Played when the weapon is picked up. Empty means weap_pickup
loopFireSound text Looped while a turret fires
loopFireSoundPlayer text Looped while a turret fires, for the player at it
stopFireSound text Played when a turret stops firing
stopFireSoundPlayer text Played when a turret stops firing, for the player at it
ammoPickupSound text Played when only its ammo is picked up
projectileSound text Played from the flying projectile
pullbackSound text Played when a grenade is made ready
fireSound text Played for a shot
fireSoundPlayer text The same for the player who holds it
lastShotSound text Played for the last shot of a clip, instead of fireSound
lastShotSoundPlayer text The same for the player who holds it
rechamberSound text Played when the bolt is worked
rechamberSoundPlayer text The same for the player who holds it
reloadSound text Played for a reload with rounds left in the clip
reloadSoundPlayer text The same for the player who holds it
reloadEmptySound text Played for a reload of an empty clip
reloadEmptySoundPlayer text The same for the player who holds it
reloadStartSound text Played before the first step of a reload
reloadStartSoundPlayer text The same for the player who holds it
reloadEndSound text Played after the last step of a reload
reloadEndSoundPlayer text The same for the player who holds it
meleeSwipeSound text Played for a melee
raiseSound text Played when the weapon is taken out. Empty means weap_raise
altSwitchSound text Played when switching to its altWeapon
putawaySound text Played when the weapon is put away. Empty means weap_putaway
noteTrackSoundA text Played at the note noteTrackSoundA in an animation of the gun
noteTrackSoundB text Played at the note noteTrackSoundB in an animation of the gun
noteTrackSoundC text Played at the note noteTrackSoundC in an animation of the gun
noteTrackSoundD text Played at the note noteTrackSoundD in an animation of the gun
fireRumble text
meleeImpactRumble text`,
  ],
  [
    'Grenade bounce',
    ['parallel', 'perpendicular']
      .flatMap((p) =>
        SURFACES.map(
          (s) =>
            `${p}${s}Bounce float Part of the speed kept when it hits ${s === 'Default' ? 'any other surface' : s.toLowerCase()} ${p === 'parallel' ? 'at a flat angle' : 'head on'}`,
        ),
      )
      .join('\n'),
  ],
];

export const UNKNOWN_GROUP = 'Not read by the game';

export const FIELDS: readonly FieldDef[] = TABLE.flatMap(([group, lines]) =>
  lines.split('\n').map((line): FieldDef => {
    const [name, kind, ...help] = line.split(' ');
    return { name, kind: kind as FieldKind, help: help.join(' '), group };
  }),
);

export const FIELD_GROUPS: readonly string[] = [...TABLE.map(([group]) => group), UNKNOWN_GROUP];

const BY_NAME = new Map(FIELDS.map((f) => [f.name.toLowerCase(), f]));

export function fieldDef(name: string): FieldDef {
  return BY_NAME.get(name.toLowerCase()) ?? { name, kind: 'text', help: '', group: UNKNOWN_GROUP };
}
