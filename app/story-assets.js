/**
 * StoryGen's committed visual canon.
 *
 * IDs in this file are signed into story and art passes. Keep migrations here
 * so an older book can still finish painting without putting retired names or
 * designs back into new prompts.
 */

export const CREATION_TYPES = Object.freeze([
  "VEHICLE",
  "CHARACTER",
  "STRUCTURE",
  "OTHER",
]);

export const STORY_WORLDS = Object.freeze({
  castle: {
    id: "castle", name: "Castle Meadow",
    terrain: "an inviting honey-stone castle beside a meadow stream, an arched stone bridge, pennants, an orchard and a broad grassy courtyard",
    palette: "sapphire blue, honey gold, leaf green, coral pennants",
    plates: Object.freeze({
      approach: "/story/assets/worlds/castle-reference.webp",
      interior: "/story/assets/worlds/castle-reference.webp",
      hazard: "/story/assets/worlds/castle-reference.webp",
      landmark: "/story/assets/worlds/castle-reference.webp",
    }),
  },
  garden: {
    id: "garden", name: "Giant Garden",
    terrain: "a tiny-person adventure among enormous sunflowers, clover leaves and strawberry plants, with stepping stones across a shallow trickle and a terracotta pot shelter; Sam remains a child at this tiny scale, not a transformed creature",
    palette: "emerald green, sunflower yellow, strawberry red, warm terracotta",
    plates: Object.freeze({
      approach: "/story/assets/worlds/garden-reference.webp",
      interior: "/story/assets/worlds/garden-reference.webp",
      hazard: "/story/assets/worlds/garden-reference.webp",
      landmark: "/story/assets/worlds/garden-reference.webp",
    }),
  },
  fossil: {
    id: "fossil", name: "Fossil Valley",
    terrain: "a sunlit prehistoric valley of broad fern meadows, red sandstone fossil cliffs, enormous old footprints in dry mud, a shallow river and rounded mesas; fossils and tracks are landscape details, not extra living characters",
    palette: "ochre sandstone, fern green, turquoise water, peach sky",
    plates: Object.freeze({
      approach: "/story/assets/worlds/fossil-reference.webp",
      interior: "/story/assets/worlds/fossil-reference.webp",
      hazard: "/story/assets/worlds/fossil-reference.webp",
      landmark: "/story/assets/worlds/fossil-reference.webp",
    }),
  },

  city: {
    id: "city",
    name: "Lantern City",
    terrain: "a warm city of looping streets, roof gardens, tram arches, and glowing wayfinding lamps",
    palette: "coral brick, teal roofs, butter-yellow lamps, indigo distance",
    plates: Object.freeze({
      approach: "/story/assets/worlds/city-approach.webp",
      interior: "/story/assets/worlds/city-interior.webp",
      hazard: "/story/assets/worlds/city-hazard.webp",
      landmark: "/story/assets/worlds/city-landmark.webp",
    }),
  },
  workshop: {
    id: "workshop",
    name: "Tinker Yard",
    terrain: "a sprawling maker yard of repair bays, pulley bridges, parts drawers, and friendly furnace light",
    palette: "mint paint, copper, warm wood, red tool chests, cream canvas",
    plates: Object.freeze({
      approach: "/story/assets/worlds/workshop-approach.webp",
      interior: "/story/assets/worlds/workshop-interior.webp",
      hazard: "/story/assets/worlds/workshop-hazard.webp",
      landmark: "/story/assets/worlds/workshop-landmark.webp",
    }),
  },
  cave: {
    id: "cave",
    name: "Echo Caverns",
    terrain: "rounded singing caverns with crystal pools, chalk paths, rope lifts, and enormous echo chambers",
    palette: "plum shadow, turquoise crystal, ochre stone, mint reflections",
    plates: Object.freeze({
      approach: "/story/assets/worlds/cave-approach.webp",
      interior: "/story/assets/worlds/cave-interior.webp",
      hazard: "/story/assets/worlds/cave-hazard.webp",
      landmark: "/story/assets/worlds/cave-landmark.webp",
    }),
  },
  sky: {
    id: "sky",
    name: "Ribbon Sky",
    terrain: "floating grass islands joined by windsocks, kite bridges, cloud tunnels, and ribbon-bright air lanes",
    palette: "clear blue, cloud cream, coral ribbons, sunflower yellow, violet storm edges",
    plates: Object.freeze({
      approach: "/story/assets/worlds/sky-approach.webp",
      interior: "/story/assets/worlds/sky-interior.webp",
      hazard: "/story/assets/worlds/sky-hazard.webp",
      landmark: "/story/assets/worlds/sky-landmark.webp",
    }),
  },
  ocean: {
    id: "ocean",
    name: "Tideglass Bay",
    terrain: "a sheltered ocean bay of stilt workshops, tide roads, sea caves, lantern buoys, and glassy shallows",
    palette: "sea-glass teal, coral, navy, sandy cream, amber lanterns",
    plates: Object.freeze({
      approach: "/story/assets/worlds/ocean-approach.webp",
      interior: "/story/assets/worlds/ocean-interior.webp",
      hazard: "/story/assets/worlds/ocean-hazard.webp",
      landmark: "/story/assets/worlds/ocean-landmark.webp",
    }),
  },
  snow: {
    id: "snow",
    name: "Snowbell Pass",
    terrain: "a friendly alpine pass of rounded snowbanks, timber tunnels, ice chimes, and warm refuge cabins",
    palette: "powder blue, cranberry red, pine teal, lavender shadow, golden windows",
    plates: Object.freeze({
      approach: "/story/assets/worlds/snow-approach.webp",
      interior: "/story/assets/worlds/snow-interior.webp",
      hazard: "/story/assets/worlds/snow-hazard.webp",
      landmark: "/story/assets/worlds/snow-landmark.webp",
    }),
  },
  jungle: {
    id: "jungle",
    name: "Jungle Falls",
    terrain: "a lush rainforest of layered waterfalls, broad leaf canopies, mossy stone terraces, vine bridges, and sheltered paths behind the falling water",
    palette: "fern green, deep jade, turquoise water, warm sandstone, golden mist",
    plates: Object.freeze({
      approach: "/story/assets/worlds/jungle-reference.webp",
      interior: "/story/assets/worlds/jungle-reference.webp",
      hazard: "/story/assets/worlds/jungle-reference.webp",
      landmark: "/story/assets/worlds/jungle-reference.webp",
    }),
  },
  desert: {
    id: "desert",
    name: "Desert Dunes",
    terrain: "a wide desert of rolling sand dunes, wind-carved sandstone arches, shaded canyon passages, oasis pools, and old wayfinding towers",
    palette: "apricot sand, terracotta stone, ochre gold, oasis teal, cool violet shadows",
    plates: Object.freeze({
      approach: "/story/assets/worlds/desert-reference.webp",
      interior: "/story/assets/worlds/desert-reference.webp",
      hazard: "/story/assets/worlds/desert-reference.webp",
      landmark: "/story/assets/worlds/desert-reference.webp",
    }),
  },
  lunar: {
    id: "lunar",
    name: "Moon Base",
    terrain: "a moon outpost of silver crater plains, low-gravity rover tracks, connected glass habitats, sheltered observation tunnels, and a landing beacon beneath a wide starry sky",
    palette: "pearl grey, midnight indigo, pale lavender, turquoise glass, amber habitat lights",
    plates: Object.freeze({
      approach: "/story/assets/worlds/lunar-reference.webp",
      interior: "/story/assets/worlds/lunar-reference.webp",
      hazard: "/story/assets/worlds/lunar-reference.webp",
      landmark: "/story/assets/worlds/lunar-reference.webp",
    }),
  },
});

export const STORY_WORLD_IDS = Object.freeze(Object.keys(STORY_WORLDS));

export const STORY_VILLAINS = Object.freeze({
  "minecraft-zombie": {
    id: "minecraft-zombie",
    name: "Minecraft Zombie",
    description: "the familiar Minecraft Zombie with a square green block head, dark pixel eyes and mouth, a teal shirt, purple trousers, exactly two green cuboid arms held forward, and exactly two block legs",
    motive: "Keeps following the traveler it spots, making Sam find a safe way past without coming within reach.",
    method: "It shambles steadily along the route with both arms forward, following Sam while he keeps a clear distance.",
    tell: "A low groan, slow square footsteps, and two green arms appearing around the corner.",
    weakness: "Its slow pursuit gives Sam time to use his creation's wheels, a climbable build feature, or a placed barrier to keep his distance and reach another route; at dawn, open sunlight leaves the zombie sheltering in shade.",
    canonicalBehavior: "Preserve Minecraft Zombie behavior and anatomy: slow shambling pursuit, a low groan, exactly two arms and two legs, green skin, teal shirt and purple trousers. Direct sunlight is hazardous to it, so show it staying in shade rather than burning; a lamp or torch is not sunlight. Resolve the encounter through distance, a physical barrier or a route Sam's creation can traverse. No biting, infection, weapons, contact with Sam, invented machinery, hypnosis, or new powers. Understanding its behavior does not tame it or make it a friendly helper.",
    homeTerrain: "shaded jungle paths, caves, ruins, and dark passages",
    scale: "roughly adult human height, taller than Sam",
    scaleAndTemperament: "Roughly adult human height; it moves with slow, persistent steps and outstretched arms, leaving Sam room to notice its approach and choose a safe route.",
    reference: "/story/assets/villains/minecraft-zombie-reference.webp",
  },
  "minecraft-ender-dragon": {
    id: "minecraft-ender-dragon",
    name: "Ender Dragon",
    description: "the familiar Minecraft Ender Dragon with a black angular segmented body, a long rectangular muzzle, vivid purple rectangular eyes, grey dorsal ridges, a long tapering tail, exactly four blocky legs, and exactly two broad dark wings",
    motive: "Patrols the open space around its perch, forcing Sam to find the right moment to cross its flight path.",
    method: "It circles overhead, commits to a swooping pass, then climbs or settles onto its perch before the next approach.",
    tell: "A wide angular wing shadow, a deep wingbeat, and two purple eyes turning toward the next flight path.",
    weakness: "The gap between a swooping pass and the next approach gives Sam time to use his creation's wheels, low build profile, or wings to reach a clear route or substantial shelter; he wins by timing and position, not by hurting the dragon.",
    canonicalBehavior: "Preserve Minecraft Ender Dragon identity: black angular body, purple eyes, a long tail, exactly four legs and two wings; it flies, circles, swoops and perches. Its dragon breath is a purple lingering cloud, never ordinary orange fire, and any shown cloud stays well away from living figures. At MILD, use distant flight and wing shadows without a breath attack. Keep room for its full wingspan and resolve through an observed flight interval, clearance or substantial cover. Do not invent switches, hypnotism, teleportation, a detachable mechanical weak point, or taming; no striking Sam, injury, or dragon death. Understanding its flight pattern does not turn it into a ride or helper.",
    homeTerrain: "wide open skies, tall perches, and distant dark towers",
    scale: "an enormous dragon with a wingspan wider than a house",
    scaleAndTemperament: "Enormous, with a house-wide wingspan and a long sweeping tail; it commands open space with broad circling flights and deliberate swoops, then pauses at its perch.",
    reference: "/story/assets/villains/minecraft-ender-dragon-reference.webp",
  },
  "minecraft-creeper": {
    id: "minecraft-creeper",
    name: "Creeper",
    description: "the familiar Minecraft Creeper with a mottled green cuboid head and upright body, the iconic dark pixel eyes and stepped downturned mouth, exactly four short block feet, and no arms or hands",
    motive: "Quietly approaches the traveler it sees, making Sam notice the closing distance before the warning hiss.",
    method: "It approaches quietly, then gives its recognizable warning hiss when too close; Sam must make space before the fuse completes.",
    tell: "Four soft square footsteps followed by the unmistakable short rising hiss.",
    weakness: "Moving far enough away interrupts its proximity fuse; Sam can use his creation's wheels, reverse gear, or an open build route to make that distance before the warning finishes.",
    canonicalBehavior: "Preserve Minecraft Creeper behavior and anatomy: mottled green cuboid body, iconic dark pixel face, exactly four feet and no arms. It approaches quietly and hisses before a close-range explosion; sufficient distance interrupts its proximity fuse. At MILD, keep the explosion an avoided threat and never detonate it. At higher intensity, prefer the same escape; any permitted blast must be distant and unoccupied, with no living figure hurt and no death depicted. Do not invent a confetti explosion, a mechanical off switch, grabbing arms, dialogue bargains, or a friendly transformation. Sam succeeds with distance, timing, and his creation's actual movement.",
    homeTerrain: "desert paths, stone passages, and quiet outdoor approaches",
    scale: "slightly shorter than an adult, with a narrow upright body",
    scaleAndTemperament: "Slightly shorter than an adult; it approaches on four short feet with unsettling quiet, then pauses in a readable warning hiss that gives Sam a chance to move away.",
    reference: "/story/assets/villains/minecraft-creeper-reference.webp",
  },
  "patchwork-prowler": {
    id: "patchwork-prowler",
    name: "The Road Ripper",
    legacyNames: Object.freeze(["The Patchwork Prowler"]),
    description: "a two-storey road-demolition crawler with a heavy stepped silhouette of black basalt blocks and rust-red steel, twin glowing rectangular amber eyes, interlocking crusher jaws, slab-armoured shoulders, and four low grinding tracks",
    motive: "Crushes every road it reaches into armour blocks for the fortress around its quarry lair.",
    method: "It tears up one road slab after another and feeds each slab through the crusher in its chest, leaving a deep jagged trench behind it.",
    tell: "Twin parallel gouges ending at a mound of crushed coral brick and square black track prints.",
    weakness: "Its crusher reverses when both exposed amber safety reflectors are lit at the same instant; paired lamps, bright colour blocks, mirrors, or a carried reflective prop can trigger them from beyond its jaws.",
    homeTerrain: "Lantern City quarry roads and tram underpasses",
    scale: "as tall as a two-storey tram arch",
    scaleAndTemperament: "As tall as a two-storey tram arch and as wide as a bus; it advances at a relentless walking pace, accelerates brutally in a straight line, pivots slowly on four tracks, and never abandons a slab once its crusher has gripped it.",
    reference: "/story/assets/villains/road-ripper-reference.webp",
    lair: "/story/assets/villains/road-ripper-lair.webp",
    menace: "/story/assets/villains/road-ripper-menace.webp",
  },
  "torque-toad": {
    id: "torque-toad",
    name: "The Bolt Reaver",
    legacyNames: Object.freeze(["Torque Toad"]),
    description: "a delivery-van-sized six-legged salvage machine built from gunmetal cuboids, copper piston joints, a ribbed parts vault, two glowing cold-white slit eyes, and a square magnetic wrench-jaw mounted beneath its armoured head",
    motive: "Dismantles working machines while searching for the one perfect component that will restart its buried factory.",
    method: "It dismantles any machine in reach by wrenching out one fastener after another with its magnetic jaw and locking every removed part inside its ribbed vault.",
    tell: "Empty threaded sockets ringed by crescent-shaped magnet burns and a trail of hot iron filings.",
    weakness: "Its vault sorter jams and forces the chest gate open when fed one oversized asymmetrical piece; a protruding build feature or carried prop can trip the sorter without entering the magnetic jaw.",
    homeTerrain: "Tinker Yard foundry lanes and abandoned assembly halls",
    scale: "the size of a delivery van on six legs",
    scaleAndTemperament: "Delivery-van-sized with a low centre of gravity; it scuttles faster than a bicycle, braces on all six piston legs before each pull, and pursues any visible fastener with cold, methodical patience.",
    reference: "/story/assets/villains/bolt-reaver-reference.webp",
    lair: "/story/assets/villains/bolt-reaver-lair.webp",
    menace: "/story/assets/villains/bolt-reaver-menace.webp",
  },
  "gloom-gull": {
    id: "gloom-gull",
    name: "The Blackwing Harrier",
    legacyNames: Object.freeze(["The Gloom Gull"]),
    description: "an industrial hunting glider with a wingspan wider than a house, layered navy-black armour feathers shaped like sharpened plates, a wedge-shaped steel head, two narrow glowing moon-white eyes, and three hooked landing claws beneath each wing",
    motive: "Tears the loudest moving parts from machines and hoards them in a cliff nest where nothing else is allowed to make a sound.",
    method: "It hunts the loudest machine by sound and tears away that machine's noisiest moving part in one committed diving strike.",
    tell: "Three parallel gouges, one oily black metal feather, and a machine that has gone abruptly silent.",
    weakness: "Its directional hearing locks onto a single repeated echo throughout a dive; a horn, hollow build feature, spinning part, or carried noisemaker can throw a louder decoy into a narrow gap it cannot turn inside.",
    homeTerrain: "Tideglass Bay sea cliffs and resonant crane yards",
    scale: "a house-wide wingspan over a horse-sized body",
    scaleAndTemperament: "Its body is horse-sized and its wings span wider than a house; it circles almost silently, dives faster than a racing car, cannot change direction once its claws drop, and waits with unnerving patience for one target to become loudest.",
    reference: "/story/assets/villains/blackwing-harrier-reference.webp",
    lair: "/story/assets/villains/blackwing-harrier-lair.webp",
    menace: "/story/assets/villains/blackwing-harrier-menace.webp",
  },
  "frostbell-giant": {
    id: "frostbell-giant",
    name: "The Frostbreaker",
    legacyNames: Object.freeze(["The Frostbell Giant"]),
    description: "a three-storey siege automaton assembled from blue-white ice blocks and black iron braces, with a cliff-like torso, glowing furnace-orange eyes behind a narrow visor, piston-driven hammer fists, and broad rectangular feet that punch through snow",
    motive: "Smashes every bridge and shelter for the iron braces it uses to hold shut a gate deep inside its glacier fortress.",
    method: "It drives one piston fist into a support and spreads branching fractures through the structure until that support collapses.",
    tell: "A fan of hexagonal cracks radiating from one square impact, dusted with blue ice and black iron grit.",
    weakness: "After each strike its piston locks fully extended and exposes an amber triangular shear-pin inside a black hexagonal collar; a hook, spoke, wing, handle, or carried prop can pull the pin so the arm folds and its own iron brace drops across the fracture.",
    homeTerrain: "Snowbell Pass viaducts and the glacier gate",
    scale: "three storeys tall with fists the size of small cars",
    scaleAndTemperament: "Three storeys tall with small-car-sized fists; it strides slowly but its piston strike is sudden, remains motionless for one beat while the arm resets, and answers resistance with another precisely aimed blow rather than a wild chase.",
    reference: "/story/assets/villains/frostbreaker-reference.webp",
    lair: "/story/assets/villains/frostbreaker-lair.webp",
    menace: "/story/assets/villains/frostbreaker-menace.webp",
  },
  "cloud-crank": {
    id: "cloud-crank",
    name: "The Storm Harrow",
    legacyNames: Object.freeze(["The Cloud Crank"]),
    description: "a freight-train-long flying turbine machine with a charcoal blockwork hull, brass armour ribs, four glowing violet porthole eyes, hooked stabiliser fins, and a barbed steel cable unspooling from a thunderhead-sized rear drum",
    motive: "Shreds bridges and air lanes so their fragments can feed the storm turbine hidden inside its black-cloud hangar.",
    method: "It drags one barbed cable through a bridge or air lane, shredding the route into a spinning wake of storm debris.",
    tell: "A corkscrew-shaped scorch furrow with chewed windsock scraps twisted around a length of black cable scale.",
    weakness: "Its reel binds when the moving cable is lifted across itself; a wing, fin, flag, hook, or carried prop can cross-feed the line so the turbine is hauled into a knot made by its own pull.",
    homeTerrain: "Ribbon Sky storm lanes and the black-cloud hangar",
    scale: "as long as a freight train",
    scaleAndTemperament: "Freight-train-long but surprisingly agile in open sky; it surges on turbine bursts, banks in huge predatory arcs, cannot hover while towing its cable, and becomes more forceful—not more careful—when the reel begins to strain.",
    reference: "/story/assets/villains/storm-harrow-reference.webp",
    lair: "/story/assets/villains/storm-harrow-lair.webp",
    menace: "/story/assets/villains/storm-harrow-menace.webp",
  },
  "echo-mole": {
    id: "echo-mole",
    name: "The Rift Burrower",
    legacyNames: Object.freeze(["The Echo Mole"]),
    description: "a bus-sized subterranean drill beast plated in interlocking plum-black stone cubes, with a rotating ochre square-toothed crown, four hydraulic digging limbs, and two rows of green sensor lights glowing through a dust-coated visor",
    motive: "Drags every vibrating machine underground to silence the caverns surrounding its deep excavation chamber.",
    method: "It follows the strongest vibration and drags its source underground through a sinkhole collapsing directly beneath it.",
    tell: "Concentric tremor rings cut into the floor, square bite marks on the rim, and a breath of warm ochre dust.",
    weakness: "Its tracker cannot change targets while a repeated rhythm continues; a wheel, hollow build feature, thumping panel, or carried tool can make a louder decoy at a reinforced dead end and draw it into its own collapsing tunnel.",
    homeTerrain: "Echo Caverns fault galleries and the deep excavation chamber",
    scale: "as long as a city bus when fully surfaced",
    scaleAndTemperament: "City-bus-long with most of its armoured body underground; it burrows faster than Sam can run, surfaces in a violent vertical burst, turns poorly in solid rock, and commits to one vibration with machine-like focus.",
    reference: "/story/assets/villains/rift-burrower-reference.webp",
    lair: "/story/assets/villains/rift-burrower-lair.webp",
    menace: "/story/assets/villains/rift-burrower-menace.webp",
  },
  "tide-tinkerer": {
    id: "tide-tinkerer",
    name: "Floodclaw",
    legacyNames: Object.freeze(["The Tide Tinkerer"]),
    description: "a crane-sized amphibious pump machine shaped from massive teal armour blocks, six copper-jointed legs, two slab claws, a square pressure tank, glowing red gauge eyes, and one ribbed black siphon trailing from its back",
    motive: "Floods dry tunnels and streets to expand the submerged territory surrounding its pressure-vault lair.",
    method: "It floods the only usable route by driving seawater through one high-pressure siphon until the passage is submerged.",
    tell: "Oil-rainbow foam on rapidly rising water beside three parallel claw scores and a pulsing black hose mark.",
    weakness: "Its siphon reverses when the exposed copper valve is pulled between pump strokes; a hook, spoke, handle, wing, or carried prop can reach the valve and send the surge back into its own pressure vault.",
    homeTerrain: "Tideglass Bay sea tunnels and drowned pump halls",
    scale: "as tall as a dock crane on six legs",
    scaleAndTemperament: "Dock-crane-tall when its legs extend; it scuttles sideways at bicycle speed, plants all six feet during each immense pump stroke, cannot move while pressure is building, and guards its rising-water line with territorial precision.",
    reference: "/story/assets/villains/floodclaw-reference.webp",
    lair: "/story/assets/villains/floodclaw-lair.webp",
    menace: "/story/assets/villains/floodclaw-menace.webp",
  },
  "ribbon-racer": {
    id: "ribbon-racer",
    name: "The Redline Ravager",
    legacyNames: Object.freeze(["The Ribbon Racer"]),
    description: "a lorry-sized armoured rival vehicle with a brutal burgundy wedge body, cream impact plates, three enormous black block-tread wheels, slit-shaped glowing electric-blue grille eyes, brass ram spars, and red boost shutters along its flanks",
    motive: "Destroys every route behind it so no other driver can reach the finish or enter its barricaded circuit.",
    method: "It rams one support column at full speed, collapsing the road or ramp that support carries.",
    tell: "Triangular tread burns leading to a square impact crater scattered with burgundy armour chips.",
    weakness: "Its steering locks whenever the red boost shutters flare; headlamps, bright colour blocks, a pennant, or a carried beacon can lay a false straight line toward its own fallen barrier, where it cannot turn and wedges itself.",
    homeTerrain: "Lantern City elevated circuits and barricaded service tunnels",
    scale: "the size of a heavy lorry",
    scaleAndTemperament: "Heavy-lorry-sized and the fastest villain on land; it launches in a straight boost, takes several seconds to brake, corners only after the shutters close, and responds to any apparent lead with immediate reckless acceleration.",
    reference: "/story/assets/villains/redline-ravager-reference.webp",
    lair: "/story/assets/villains/redline-ravager-lair.webp",
    menace: "/story/assets/villains/redline-ravager-menace.webp",
  },
  "sootcap-collector": {
    id: "sootcap-collector",
    name: "Cinderjaw",
    legacyNames: Object.freeze(["The Sootcap Collector"]),
    description: "a two-storey mobile furnace beast with a heavy charcoal-brick torso, riveted mint-black armour, four piston legs, a blazing rectangular mouth, two deep-set glowing orange eyes, an iron chimney spine, and a fan-shaped spark nozzle between slab jaws",
    motive: "Burns wooden and canvas structures so it can drag the charred beams back to feed the forge inside its furnace lair.",
    method: "It ignites one wooden or fabric structure at a time by blasting it with a single fan-shaped jet of sparks.",
    tell: "A gear-toothed scorch halo around the first flame, scattered with hot black clinker and mint paint flakes.",
    weakness: "Its spark jet cuts out when the hinged intake damper above the furnace throat is held shut; a broad wing, panel, flat build part, or carried shield can reach and press the damper without approaching the hot mouth.",
    homeTerrain: "Tinker Yard timber gantries and the sealed furnace hall",
    scale: "two storeys tall on four piston legs",
    scaleAndTemperament: "Two storeys tall and massively top-heavy; it stomps at a steady walking pace, must brace all four piston legs before each spark blast, turns slowly while the furnace is open, and advances without hesitation through smoke and falling debris.",
    reference: "/story/assets/villains/cinderjaw-reference.webp",
    lair: "/story/assets/villains/cinderjaw-lair.webp",
    menace: "/story/assets/villains/cinderjaw-menace.webp",
  },
});

export const STORY_VILLAIN_IDS = Object.freeze(Object.keys(STORY_VILLAINS));

export const SUPPORTING_CAST = Object.freeze({
  "mira-mender": {
    id: "mira-mender",
    name: "Mira Mender",
    role: "a calm mechanic who can diagnose and repair almost anything",
    description: "a warm adult mechanic with brown skin, silver-streaked dark curls, teal coveralls, coral scarf, round amber goggles, and a canvas tool roll",
    reference: "/story/assets/supporting-cast/mira-mender-reference.webp",
  },
  pipkin: {
    id: "pipkin",
    name: "Pipkin",
    role: "a tiny curious creature who tags along and notices overlooked things",
    description: "a knee-high round mint creature with two leaf sprouts, tiny teal feet, cream cheeks, and wide dark eyes",
    reference: "/story/assets/supporting-cast/pipkin-reference.webp",
  },
  "rue-rally": {
    id: "rue-rally",
    name: "Rue Rally",
    role: "a friendly rival driver who loves a fair race and a daring shortcut",
    description: "a small original clockwork driver with a cream helmet, burgundy visor, copper face, teal racing jacket, and one ribbon pennant",
    reference: "/story/assets/supporting-cast/rue-rally-reference.webp",
  },
  "luma-lookout": {
    id: "luma-lookout",
    name: "Luma Lookout",
    role: "a sharp-eyed lookout who spots weather and blocked routes from far away",
    description: "a small long-legged golden-and-indigo fantasy bird with round spectacles, a rolled brass telescope, scarf, and soft paddle-shaped wings",
    reference: "/story/assets/supporting-cast/luma-lookout-reference.webp",
  },
  "bixby-beacon": {
    id: "bixby-beacon",
    name: "Bixby Beacon",
    role: "a patient route keeper who remembers paths and relights dark landmarks",
    description: "a waist-high wooden lantern keeper with a round paper-shade head, mint rain cape, tiny brass boots, and a warm amber chest light",
    reference: "/story/assets/supporting-cast/bixby-beacon-reference.webp",
  },
});

export const SUPPORTING_CAST_IDS = Object.freeze(Object.keys(SUPPORTING_CAST));

export const HOME_BASE = Object.freeze({
  id: "sams-workroom",
  name: "Sam's Workroom Garage",
  description: "the same warm garage-workroom with a broad wooden build table, teal rolling door, red parts drawers, hanging paper plans, amber task lamp, tool pegboard, and a star-shaped window",
  plates: Object.freeze({
    day: "/story/assets/home-base/workroom-day.webp",
    night: "/story/assets/home-base/workroom-night.webp",
  }),
});

export const STYLE_ANCHOR_PATH = "/story/assets/style/style-anchor.webp";

const LEGACY_VILLAIN_IDS = Object.freeze({
  "brick-snatcher": "patchwork-prowler",
  "giggle-glitch": "sootcap-collector",
  "gear-king": "torque-toad",
  "shadow-dragon": "cloud-crank",
  "block-shambler": "frostbell-giant",
  "green-hisser": "echo-mole",
});

const LEGACY_WORLD_IDS = Object.freeze({
  "open-world": "city",
  "brick-city": "city",
  "night-road": "city",
  "turbo-lab": "workshop",
  "robot-workshop": "workshop",
  "block-world": "cave",
  "dinosaur-valley": "cave",
  "moon-base": "sky",
  "storm-harbour": "ocean",
  "doodle-island": "ocean",
});

export function canonicalStoryVillainId(value) {
  if (typeof value !== "string") return value;
  return LEGACY_VILLAIN_IDS[value] ?? value;
}

export function canonicalStoryWorldId(value) {
  if (typeof value !== "string") return value;
  return LEGACY_WORLD_IDS[value] ?? value;
}

export function storyWorld(value) {
  return STORY_WORLDS[canonicalStoryWorldId(value)] ?? null;
}

export function storyVillain(value) {
  return STORY_VILLAINS[canonicalStoryVillainId(value)] ?? null;
}

/**
 * High-intensity stories get one additional villain context plate. The neutral
 * sheet remains the identity source; these plates only lock the antagonist's
 * lair language and peak-action scale without changing the painted house style.
 */
export function villainContextPlateForPage(value, pageNumber, intensity = "MILD", scene = null) {
  const villain = storyVillain(value);
  if (!villain || !["ADVENTURE", "THRILLING"].includes(intensity)) return null;
  if (scene) {
    // Scene plans own the encounter's timing. A neutral identity sheet is enough
    // for calm encounters; never infer a lair from a late page number.
    return scene.tension === "urgent" && villain.menace
      ? Object.freeze({ kind: "menace", path: villain.menace })
      : null;
  }
  if (pageNumber >= 4 && pageNumber <= 6 && villain.menace) {
    return Object.freeze({ kind: "menace", path: villain.menace });
  }
  if ((pageNumber === 7 || pageNumber === 8) && villain.lair) {
    return Object.freeze({ kind: "lair", path: villain.lair });
  }
  return null;
}

export function supportingCharacter(value) {
  return SUPPORTING_CAST[value] ?? null;
}

export function worldPlateForPage(worldId, pageNumber, scene = null) {
  if (scene) {
    if (scene.locationKind === "home") {
      return ["night", "dusk"].includes(scene.timeOfDay) ? HOME_BASE.plates.night : HOME_BASE.plates.day;
    }
    const world = storyWorld(worldId);
    return world?.plates[scene.locationKind] ?? null;
  }
  if (pageNumber === 1) return HOME_BASE.plates.day;
  if (pageNumber === 9) return HOME_BASE.plates.night;
  const world = storyWorld(worldId);
  if (!world) return null;
  if (pageNumber === 2) return world.plates.approach;
  if (pageNumber === 3 || pageNumber === 8) return world.plates.landmark;
  if (pageNumber === 4 || pageNumber === 5 || pageNumber === 6) return world.plates.hazard;
  return world.plates.interior;
}
