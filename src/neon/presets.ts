import { pickAntiPaletteMatte } from './antiPalette.ts';
import type {
  ArtDirectionSpec,
  LevelDefinition,
  StyleManifest,
  StylePalette,
  StylePhysics,
  StyleSynthProfile,
  SynthPresetId,
} from './types.ts';

export interface CuratedStylePreset {
  styleId: string;
  displayName: string;
  pitch: string;
  materialTag: SynthPresetId;
  keywords: string[];
  heroSilhouette: string;
  poseList: string[];
  obstacleSet: [string, string, string];
  platformStyle: string;
  parallaxLayers: string[];
  palette: StylePalette;
  stickerBorderPx: number;
  artDirection: ArtDirectionSpec;
  physics: StylePhysics;
  synth: StyleSynthProfile;
  level: LevelDefinition;
}

/**
 * Shared 2400x600 micro-level geometry tuned so mid-jump style swaps feel seamless
 * across all core demo styles without breaking platform clearances or hero trajectory.
 */
export function createStandardMicroLevel(
  id: string,
  name: string,
): LevelDefinition {
  return {
    id,
    name,
    width: 2400,
    height: 600,
    spawn: { x: 110, y: 410 },
    goal: { x: 2170, y: 310, w: 72, h: 96 },
    platforms: [
      { id: 'ground-start', x: 0, y: 490, w: 540, h: 110, kind: 'solid' },
      { id: 'step-1', x: 360, y: 385, w: 170, h: 32, kind: 'oneway' },
      { id: 'gap-bridge-1', x: 620, y: 445, w: 260, h: 155, kind: 'solid' },
      { id: 'high-ledge-1', x: 830, y: 330, w: 190, h: 32, kind: 'oneway' },
      { id: 'mid-run', x: 980, y: 470, w: 460, h: 130, kind: 'solid' },
      { id: 'mid-step', x: 1220, y: 355, w: 175, h: 32, kind: 'oneway' },
      { id: 'island-2', x: 1525, y: 425, w: 265, h: 175, kind: 'solid' },
      { id: 'high-vault', x: 1740, y: 315, w: 180, h: 32, kind: 'oneway' },
      { id: 'goal-deck', x: 1980, y: 406, w: 420, h: 194, kind: 'goal_pad' },
    ],
    hazards: [
      {
        id: 'hz-1',
        x: 420,
        y: 442,
        w: 44,
        h: 44,
        sprite: 'hazard_1',
        patrol: { axis: 'x', range: 70, speed: 1.5, phase: 0 },
      },
      {
        id: 'hz-2',
        x: 730,
        y: 398,
        w: 46,
        h: 46,
        sprite: 'hazard_2',
        patrol: { axis: 'y', range: 26, speed: 2.2, phase: 1.1 },
      },
      {
        id: 'hz-3',
        x: 1120,
        y: 422,
        w: 46,
        h: 46,
        sprite: 'hazard_3',
        patrol: { axis: 'x', range: 95, speed: 1.9, phase: 0.4 },
      },
      {
        id: 'hz-4',
        x: 1620,
        y: 378,
        w: 44,
        h: 44,
        sprite: 'hazard_1',
        patrol: { axis: 'x', range: 65, speed: 2.1, phase: 2.2 },
      },
      {
        id: 'hz-5',
        x: 1815,
        y: 268,
        w: 42,
        h: 42,
        sprite: 'hazard_2',
        patrol: { axis: 'y', range: 20, speed: 2.6, phase: 0.7 },
      },
    ],
  };
}

export const CURATED_STYLE_PRESETS: Readonly<Record<string, CuratedStylePreset>> = {
  'ballpoint-doodle': {
    styleId: 'ballpoint-doodle',
    displayName: 'Ballpoint Doodle',
    pitch: 'A notebook-margin stick-cup hero leaps past ink blots and paperclips on lined paper',
    materialTag: 'ballpoint',
    keywords: ['ballpoint', 'doodle', 'notebook', 'sketch', 'pen', 'ink', 'paper', 'margin'],
    heroSilhouette:
      'Charming hand-sketched mini coffee cup mascot with energetic scribble legs, expressive wide ink eyes, and tiny steam curl',
    poseList: ['idle', 'jump'],
    obstacleSet: [
      'Spiky splattered blue ink blot creature',
      'Twisted metallic paperclip spring trap',
      'Fierce doodled spiral coffee bean boulder',
    ],
    platformStyle:
      'Cross-hatched spiral notebook margin ruler ledges with double-inked outlines and highlighter yellow accent stripe',
    parallaxLayers: [
      'Cream ruled notebook paper sky with faint cyan horizontal lines and red margin rule',
      'Doodled coffeehouse skyline, floating paper airplanes, and spiral notebook wire holes',
      'Sketchy cross-hatched desk edge foreground with loose doodle stars',
    ],
    palette: {
      primary: '#1d4ed8',
      secondary: '#f59e0b',
      accent: '#dc2626',
      ink: '#172554',
      surface: '#faf6eb',
      stickerBorder: '#fffdf7',
    },
    stickerBorderPx: 6,
    artDirection: {
      medium: 'Bic blue and black ballpoint pen sketch with yellow highlighter accents on warm notebook paper',
      lineWeight: '2.5px hand-drawn slightly jittery ballpoint ink contour with tight 45-degree cross-hatching',
      shading: 'Parallel ballpoint pen hatch marks and dense ink stipple shadows, zero soft airbrushing',
      surfaceTexture: 'Crisp fibrous tooth of cream lined school notebook paper',
      lighting: 'Flat graphic top-left sketchbook illumination with crisp ink hatching',
      paletteRules: 'Restrict strictly to cobalt ballpoint blue (#1d4ed8), dark navy ink (#172554), red margin ink (#dc2626), highlighter amber (#f59e0b), and cream paper (#faf6eb)',
      negativeConstraints: [
        'no photorealistic 3D rendering',
        'no soft gradients or lens blur',
        'no drop shadow painted onto the matte background',
        'no text labels or numbers inside the sprite cells',
      ],
      goalTotemDescription: 'Triumphant doodled golden-highlighted espresso trophy cup with radiating ink starbursts',
      backdropTheme: 'Seamless panoramic notebook-paper world with hand-drawn mountains, floating mugs, clouds, and ruled grid lines',
      terrainTheme: 'Seamless sketchy ink-hatched desktop ruler and torn notebook paper ground strip',
    },
    physics: {
      gravity: 1680,
      jumpVelocity: -645,
      moveSpeed: 315,
      airControl: 0.85,
      groundAccel: 2600,
      groundFriction: 0.82,
      maxFallSpeed: 880,
      coyoteTimeMs: 110,
      jumpBufferMs: 120,
      squashJump: [0.84, 1.2],
      squashLand: [1.2, 0.82],
      maxTiltRad: 0.16,
    },
    synth: {
      preset: 'ballpoint',
      materialLabel: 'Ballpoint Scratch & Paper Pop',
      baseFreqHz: 330,
      oscType: 'triangle',
      harmonicRatio: 2.0,
      filterFreqHz: 2600,
      filterQ: 2.2,
      attackMs: 4,
      decayMs: 95,
      noiseMix: 0.28,
      detuneCents: 6,
      scale: [0, 2, 4, 7, 9, 12, 14],
    },
    level: createStandardMicroLevel('ballpoint-doodle-lvl', 'Margin Sprint'),
  },

  'delft-porcelain': {
    styleId: 'delft-porcelain',
    displayName: 'Delft Porcelain Mug',
    pitch: 'A glazed Delft-blue ceramic mug hero hops over roasted coffee beans and porcelain shards',
    materialTag: 'porcelain',
    keywords: ['delft', 'porcelain', 'mug', 'ceramic', 'china', 'pottery', 'blue', 'coffee', 'teacup'],
    heroSilhouette:
      'Stout hand-painted Delftware porcelain teacup adventurer with glossy cobalt floral scrollwork, curved ear handle, and brass-rimmed saucer boots',
    poseList: ['idle', 'jump'],
    obstacleSet: [
      'Glossy dark-roasted coffee bean roller with ceramic crackle sheen',
      'Ornate cobalt-and-white jagged porcelain shard spike',
      'Steaming miniature espresso kettle sentinel with brass spout',
    ],
    platformStyle:
      'Glazed Dutch Delftware square ceramic wall tiles with cobalt windmill corners, fine craquelure glaze lines, and crisp bevel edges',
    parallaxLayers: [
      'Warm glazed bone-china sky with subtle hand-painted cobalt cloud scrolls',
      'Panoramic Dutch canal gables, Delft windmills, and ceramic tulip silhouettes in cobalt wash',
      'Polished glazed earthenware counter ledge with cobalt rim banding',
    ],
    palette: {
      primary: '#1b4793',
      secondary: '#5b8fd9',
      accent: '#c89232',
      ink: '#0e2452',
      surface: '#f4f6fa',
      stickerBorder: '#f7f1e3',
    },
    stickerBorderPx: 6,
    artDirection: {
      medium: 'Traditional hand-painted Dutch Delftware tin-glazed earthenware pottery illustration',
      lineWeight: 'Clean 3px cobalt-navy brush contour (#0e2452) with delicate tapered ceramic brushwork',
      shading: 'Translucent cobalt-blue watercolor-like underglaze washes with crisp white glossy specular highlights',
      surfaceTexture: 'Smooth high-gloss porcelain glaze with micro-craquelure ceramic sheen',
      lighting: 'Bright studio gallery reflection with sharp curved porcelain specular streaks',
      paletteRules: 'Strictly Delft cobalt blue (#1b4793), deep underglaze indigo (#0e2452), pale powder blue (#5b8fd9), kiln-fired bone white (#f4f6fa), and restrained gold kintsugi accent (#c89232)',
      negativeConstraints: [
        'no neon colors inside the sprites',
        'no painterly background bleed into the matte chroma color',
        'no soft outer glow or cast floor shadow on the matte',
        'no text, watermarks, or grid lines',
      ],
      goalTotemDescription: 'Grand gilded Delftware porcelain teapot shrine crowned with a swirling cobalt steam plume',
      backdropTheme: 'Seamless horizontal Delftware ceramic mural featuring Dutch canal rooftops, windmills, tulip arches, and cobalt cloud scrolls on glazed white porcelain',
      terrainTheme: 'Seamless row of interlocking glazed Delft ceramic tiles with cobalt floral corner motifs',
    },
    physics: {
      gravity: 1790,
      jumpVelocity: -670,
      moveSpeed: 305,
      airControl: 0.78,
      groundAccel: 2350,
      groundFriction: 0.86,
      maxFallSpeed: 920,
      coyoteTimeMs: 115,
      jumpBufferMs: 125,
      squashJump: [0.88, 1.15],
      squashLand: [1.16, 0.86],
      maxTiltRad: 0.12,
    },
    synth: {
      preset: 'porcelain',
      materialLabel: 'Glazed Ceramic Clink & Chime',
      baseFreqHz: 587.33,
      oscType: 'sine',
      harmonicRatio: 2.756,
      filterFreqHz: 4800,
      filterQ: 6.5,
      attackMs: 2,
      decayMs: 210,
      noiseMix: 0.08,
      detuneCents: 2,
      scale: [0, 2, 4, 7, 9, 12, 16],
    },
    level: createStandardMicroLevel('delft-porcelain-lvl', 'Delft Kiln Run'),
  },

  'comic-halftone': {
    styleId: 'comic-halftone',
    displayName: 'Silver-Age Comic Panel',
    pitch: 'A bold halftone comic hero vaults across newsprint girders dodging zapping ink bombs',
    materialTag: 'comic',
    keywords: ['comic', 'panel', 'halftone', 'manga', 'pop', 'superhero', 'ben-day', 'zine'],
    heroSilhouette:
      'Dynamic pop-art action mug superhero wearing a snapping crimson cape, heavy black brush shadows, and bright yellow lightning badge',
    poseList: ['idle', 'jump'],
    obstacleSet: [
      'Crackling electric-yellow jagged zap spark mine',
      'Grinning round comic ink-bomb with sizzling fuse',
      'Spiked halftone speech-burst hazard star',
    ],
    platformStyle:
      'Thick-inked comic gutter steel beams filled with Ben-Day cyan halftone dots and high-contrast solid black shadow undersides',
    parallaxLayers: [
      'Sunburst newsprint amber-and-cream comic sky with oversized Ben-Day dot gradients',
      'Dramatic silver-age city skyline in stark ink silhouettes and cyan-magenta four-color registration offsets',
      'Chunky comic panel border girders and dramatic speed-line accents',
    ],
    palette: {
      primary: '#e11d48',
      secondary: '#facc15',
      accent: '#0284c7',
      ink: '#09090b',
      surface: '#fef3c7',
      stickerBorder: '#fff9eb',
    },
    stickerBorderPx: 6,
    artDirection: {
      medium: '1960s four-color offset newsprint comic book art with bold India ink brush lines and Ben-Day halftone dots',
      lineWeight: 'Heavy expressive 4px solid black India ink outlines (#09090b) with feathering shadow blocks',
      shading: 'Crisp cel-shaded color blocks layered with visible Ben-Day halftone dot patterns and stark black ink spotting',
      surfaceTexture: 'Slightly warm vintage newsprint paper grain with subtle CMYK print registration character',
      lighting: 'High-contrast dramatic comic key light with hard geometric shadow shapes',
      paletteRules: 'Strictly punchy comic crimson (#e11d48), process yellow (#facc15), cyan-blue (#0284c7), deep ink black (#09090b), and aged newsprint cream (#fef3c7)',
      negativeConstraints: [
        'no muddy photorealism or 3D gradients',
        'no speech bubble text inside sprite cells',
        'no cast shadows on the solid matte background',
        'no thin blurry outlines',
      ],
      goalTotemDescription: 'Heroic golden comic star trophy bursting with graphic halftone rays',
      backdropTheme: 'Seamless horizontal retro comic cityscape with bold ink skyscrapers, dramatic starburst sky, and Ben-Day halftone dot clouds',
      terrainTheme: 'Seamless riveted comic-book steel rooftop girder beam with heavy ink cross-shadows',
    },
    physics: {
      gravity: 1860,
      jumpVelocity: -700,
      moveSpeed: 345,
      airControl: 0.92,
      groundAccel: 3200,
      groundFriction: 0.78,
      maxFallSpeed: 960,
      coyoteTimeMs: 120,
      jumpBufferMs: 135,
      squashJump: [0.78, 1.28],
      squashLand: [1.28, 0.76],
      maxTiltRad: 0.22,
    },
    synth: {
      preset: 'comic',
      materialLabel: 'Halftone Brass & Arcade Zap',
      baseFreqHz: 261.63,
      oscType: 'sawtooth',
      harmonicRatio: 1.5,
      filterFreqHz: 2200,
      filterQ: 4.0,
      attackMs: 3,
      decayMs: 130,
      noiseMix: 0.18,
      detuneCents: 14,
      scale: [0, 3, 5, 7, 10, 12, 15],
    },
    level: createStandardMicroLevel('comic-panel-lvl', 'Gutter Leap'),
  },

  'felt-patch': {
    styleId: 'felt-patch',
    displayName: 'Stitched Felt Patch',
    pitch: 'An embroidered wool-felt plush hero bounces over wooden buttons and brass sewing pins',
    materialTag: 'felt',
    keywords: ['felt', 'patch', 'swatch', 'fabric', 'stitch', 'wool', 'plush', 'craft', 'embroidery'],
    heroSilhouette:
      'Chunky hand-cut mustard-and-teal wool felt mug buddy with thick cream blanket-stitch edging, glossy button eyes, and stitched cheek blush',
    poseList: ['idle', 'jump'],
    obstacleSet: [
      'Chunky carved dark-walnut four-hole sewing button roller',
      'Coiled crimson pincushion thistle with brass pinheads',
      'Tangled terracotta embroidery-thread spool hazard',
    ],
    platformStyle:
      'Thick layered sage-and-ochre craft felt slabs bordered by chunky cream whip-stitch embroidery thread',
    parallaxLayers: [
      'Warm oatmeal woven linen cloth backdrop with subtle stitched star constellations',
      'Layered overlapping cut-felt rolling hills, stitched pine patches, and appliqued cloud puffs',
      'Chunky quilted denim-and-felt tabletop craft mat strip with running-stitch trim',
    ],
    palette: {
      primary: '#d97706',
      secondary: '#0f766e',
      accent: '#be123c',
      ink: '#3f2e26',
      surface: '#f5ede0',
      stickerBorder: '#f7f1e3',
    },
    stickerBorderPx: 6,
    artDirection: {
      medium: 'Tactile stop-motion wool felt applique craft diorama with hand-sewn embroidery thread stitching',
      lineWeight: '3px chunky embroidered blanket-stitch thread edge in dark espresso (#3f2e26) and warm cream',
      shading: 'Soft directional studio macro lighting revealing fuzzy wool fiber nap and layered cloth thickness',
      surfaceTexture: 'Dense fibrous merino craft felt, matte woven linen, and twisted cotton embroidery floss',
      lighting: 'Cozy diffused tabletop macro light with soft fabric rim fuzz (no cast shadow onto matte)',
      paletteRules: 'Strictly warm ochre felt (#d97706), deep craft teal (#0f766e), berry crimson (#be123c), cocoa stitch thread (#3f2e26), and oatmeal linen (#f5ede0)',
      negativeConstraints: [
        'no glossy plastic or metallic chrome look',
        'no flat vector smoothness without felt fiber texture',
        'no soft drop shadow bleeding into the solid matte color',
        'no text labels',
      ],
      goalTotemDescription: 'Plush golden stitched trophy pennant badge with red embroidered ribbon tails',
      backdropTheme: 'Seamless horizontal appliqued wool-felt storybook landscape with stitched hills, button suns, and quilted linen sky',
      terrainTheme: 'Seamless thick layered green-and-brown stitched craft felt meadow strip',
    },
    physics: {
      gravity: 1480,
      jumpVelocity: -615,
      moveSpeed: 295,
      airControl: 0.88,
      groundAccel: 2150,
      groundFriction: 0.74,
      maxFallSpeed: 790,
      coyoteTimeMs: 135,
      jumpBufferMs: 140,
      squashJump: [0.8, 1.24],
      squashLand: [1.26, 0.78],
      maxTiltRad: 0.19,
    },
    synth: {
      preset: 'felt',
      materialLabel: 'Plush Wool Marimba & Soft Thump',
      baseFreqHz: 220,
      oscType: 'sine',
      harmonicRatio: 2.0,
      filterFreqHz: 1150,
      filterQ: 1.4,
      attackMs: 12,
      decayMs: 185,
      noiseMix: 0.22,
      detuneCents: 4,
      scale: [0, 2, 4, 7, 9, 12],
    },
    level: createStandardMicroLevel('felt-patch-lvl', 'Patchwork Bounce'),
  },

  'desk-platformer': {
    styleId: 'desk-platformer',
    displayName: 'Desk Platformer (Vision Mode)',
    pitch: 'A real workspace desk repainted into a stylized miniature diorama where keyboards and notebooks become platforms',
    materialTag: 'custom',
    keywords: ['desk', 'keyboard', 'laptop', 'workspace', 'office', 'monitor', 'table'],
    heroSilhouette:
      'Tiny stylized ceramic espresso-cup explorer wearing a paperclip grappling hook on a miniature sunlit studio desk',
    poseList: ['idle', 'jump'],
    obstacleSet: [
      'Rolling brass-ferrule pencil stub hazard',
      'Bouncing pink rubber eraser block',
      'Crackling coiled USB cable spark hazard',
    ],
    platformStyle:
      'Stylized illustrated wooden desk ledges, mechanical keyboard keycap bridges, and hardcover notebook spines',
    parallaxLayers: [
      'Warm sunlit studio wall with soft painted pegboard silhouettes',
      'Repainted desktop diorama horizon with stylized monitor frames, desk lamp arc, and potted succulent',
      'Tactile oak desk grain foreground lip with subtle brass ruler ticks',
    ],
    palette: {
      primary: '#b45309',
      secondary: '#2563eb',
      accent: '#dc2626',
      ink: '#1f2937',
      surface: '#f3ece1',
      stickerBorder: '#f7f1e3',
    },
    stickerBorderPx: 6,
    artDirection: {
      medium: 'Stylized gouache and ink miniature architectural diorama illustration of a creative workspace desk',
      lineWeight: '3px crisp charcoal-ink illustration linework (#1f2937)',
      shading: 'Warm gouache brush planes with clean sunlit rim highlights',
      surfaceTexture: 'Matte watercolor-board gouache texture with subtle warm woodgrain character',
      lighting: 'Golden desk-lamp key light from upper right',
      paletteRules: 'Warm walnut amber (#b45309), cobalt stationery blue (#2563eb), crimson desk-clip accent (#dc2626), slate ink (#1f2937), and sunlit parchment (#f3ece1)',
      negativeConstraints: [
        'no unedited raw photo noise',
        'no cast shadows on the solid matte color',
        'no illegible text labels',
      ],
      goalTotemDescription: 'Glowing brass desk-lamp trophy bell with golden starlight burst',
      backdropTheme: 'Seamless stylized gouache studio workspace backdrop with warm sunlit wall, pegboard, and distant bookshelves',
      terrainTheme: 'Seamless warm oak wooden desk edge strip with gouache ink woodgrain',
    },
    physics: {
      gravity: 1700,
      jumpVelocity: -650,
      moveSpeed: 315,
      airControl: 0.84,
      groundAccel: 2550,
      groundFriction: 0.81,
      maxFallSpeed: 890,
      coyoteTimeMs: 115,
      jumpBufferMs: 125,
      squashJump: [0.84, 1.18],
      squashLand: [1.18, 0.84],
      maxTiltRad: 0.15,
    },
    synth: {
      preset: 'custom',
      materialLabel: 'Tactile Keycap Click & Wood Knock',
      baseFreqHz: 293.66,
      oscType: 'triangle',
      harmonicRatio: 2.5,
      filterFreqHz: 2100,
      filterQ: 2.8,
      attackMs: 3,
      decayMs: 115,
      noiseMix: 0.2,
      detuneCents: 5,
      scale: [0, 2, 5, 7, 9, 12],
    },
    level: createStandardMicroLevel('desk-platformer-lvl', 'Desktop Diorama'),
  },
};

export const DEMO_STYLE_ORDER: readonly string[] = [
  'ballpoint-doodle',
  'delft-porcelain',
  'comic-halftone',
  'felt-patch',
] as const;

export const STYLE_ID_ALIASES: Readonly<Record<string, string>> = {
  'delft-mug': 'delft-porcelain',
  'comic-panel': 'comic-halftone',
  'halftone-comic': 'comic-halftone',
  'stitched-felt': 'felt-patch',
};

export function resolveStyleAlias(styleId: string): string {
  const key = styleId.trim().toLowerCase();
  return STYLE_ID_ALIASES[key] ?? key;
}

export function buildManifestForPreset(preset: CuratedStylePreset): {
  manifest: StyleManifest;
  antiPalette: ReturnType<typeof pickAntiPaletteMatte>;
} {
  const paletteHexes = [
    preset.palette.primary,
    preset.palette.secondary,
    preset.palette.accent,
    preset.palette.ink,
    preset.palette.surface,
    preset.palette.stickerBorder,
  ];
  const antiPalette = pickAntiPaletteMatte(paletteHexes);

  const manifest: StyleManifest = {
    heroSilhouette: preset.heroSilhouette,
    poseList: [...preset.poseList],
    obstacleSet: [...preset.obstacleSet] as [string, string, string],
    platformStyle: preset.platformStyle,
    parallaxLayers: [...preset.parallaxLayers],
    palette: { ...preset.palette },
    antiPaletteMatte: antiPalette.hex,
    stickerBorderPx: preset.stickerBorderPx,
    prompts: {
      spriteSheet: '',
      backdropStrip: '',
      terrainStrip: '',
    },
  };

  return { manifest, antiPalette };
}
