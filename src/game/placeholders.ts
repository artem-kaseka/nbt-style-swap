import type {
  SpriteId,
  SpriteRegion,
  StylePack,
  UiAssetsManifest,
} from './types';

/**
 * Standard 4x2 structured sprite sheet layout (7 active cells + 1 spare):
 * Row 0: hero_idle | hero_jump | hazard_1 | hazard_2
 * Row 1: hazard_3  | platform_tile | goal_totem | (spare)
 */
export const STANDARD_SHEET_REGIONS: Record<SpriteId, SpriteRegion> = {
  hero_idle: { x: 0.0, y: 0.0, w: 0.25, h: 0.5 },
  hero_jump: { x: 0.25, y: 0.0, w: 0.25, h: 0.5 },
  hazard_1: { x: 0.5, y: 0.0, w: 0.25, h: 0.5 },
  hazard_2: { x: 0.75, y: 0.0, w: 0.25, h: 0.5 },
  hazard_3: { x: 0.0, y: 0.5, w: 0.25, h: 0.5 },
  platform_tile: { x: 0.25, y: 0.5, w: 0.25, h: 0.5 },
  goal_totem: { x: 0.5, y: 0.5, w: 0.25, h: 0.5 },
};

/**
 * Placeholder UI surface manifest while NB3 is on HOLD.
 * Replaced automatically when public/assets/ui/manifest.json provides NB3 URLs.
 */
export const DEFAULT_UI_ASSETS_MANIFEST: UiAssetsManifest = {
  cabinetFrame: {
    url: null,
    placeholder: true,
    label: 'NB3 PLACEHOLDER · CABINET BEZEL FRAME',
  },
  dropzoneCard: {
    url: null,
    placeholder: true,
    label: 'NB3 PLACEHOLDER · GLOWING DROPZONE SLOT',
  },
  endCardBackdrop: {
    url: null,
    placeholder: true,
    label: 'NB3 PLACEHOLDER · VICTORY END CARD',
  },
};

/**
 * Placeholder style packs flagged placeholder: true until NB3 clearance is lifted
 * and worker-pipeline populates /assets/styles/index.json with real NB3 imagery.
 */
export const PLACEHOLDER_STYLE_PACKS: StylePack[] = [
  {
    id: 'ballpoint-doodle',
    name: 'Ballpoint Doodle',
    pitch: 'A notebook-margin mug hero dodges scribbled coffee stains and paperclips',
    materialTag: 'ballpoint',
    source: 'cached',
    latencyMs: 0,
    placeholder: true,
    manifest: {
      heroSilhouette: 'Compact hand-inked cup sprinter with stubby sneakers and crosshatched cap',
      poseList: ['idle', 'jump'],
      obstacleSet: ['Spiky ink blot', 'Bent paperclip trap', 'Rolling coffee bean'],
      platformStyle: 'Torn ruled-notebook strips with blue ballpoint crosshatch shadow',
      parallaxLayers: ['Graph-paper sky grid', 'Doodled desk skyline silhouette'],
      palette: {
        primary: '#1E3A8A',
        secondary: '#3B82F6',
        accent: '#E11D48',
        ink: '#172554',
        surface: '#F4F1EA',
        stickerBorder: '#FAF7F0',
      },
      antiPaletteMatte: '#00E676',
      stickerBorderPx: 6,
      prompts: {
        spriteSheet:
          '2D game sprite sheet on flat #00E676 matte background, 4x2 grid, blue ballpoint pen sketch on cream paper style, crisp crosshatching, hero idle, hero jump, 3 doodle hazards, ruled-paper platform tile, trophy flag.',
        backdropStrip:
          'Seamless horizontal parallax backdrop strip, lined notebook paper with faint blue ballpoint desk doodles, warm cream paper tone, clean studio lighting.',
        terrainStrip:
          'Seamless foreground strip of torn paper margin sketches and pen nib dust on flat #00E676 matte.',
      },
    },
    physics: {
      gravity: 1680,
      jumpVelocity: -645,
      moveSpeed: 315,
      airControl: 0.88,
      groundAccel: 2600,
      groundFriction: 0.82,
      maxFallSpeed: 880,
      coyoteTimeMs: 110,
      jumpBufferMs: 125,
      squashJump: [0.76, 1.3],
      squashLand: [1.32, 0.72],
      maxTiltRad: 0.22,
    },
    synth: {
      preset: 'ballpoint',
      materialLabel: 'Ballpoint Scratch · Paper Click',
      baseFreqHz: 330,
      oscType: 'triangle',
      harmonicRatio: 2.0,
      filterFreqHz: 2400,
      filterQ: 2.2,
      attackMs: 4,
      decayMs: 110,
      noiseMix: 0.34,
      detuneCents: 6,
      scale: [0, 2, 4, 7, 9, 12],
    },
    assets: {
      referenceImage: {
        url: null,
        placeholder: true,
        label: 'REF PLACEHOLDER · BALLPOINT DOODLE',
      },
      spriteSheet: {
        url: null,
        keyedUrl: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · BALLPOINT SPRITE SHEET',
        matteColor: '#00E676',
        applyDieCutBorder: true,
        grid: { cols: 4, rows: 2 },
        regions: STANDARD_SHEET_REGIONS,
      },
      backdropStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · BALLPOINT PARALLAX BACKDROP',
        parallaxFactor: 0.28,
        seamlessX: true,
      },
      terrainStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · BALLPOINT TERRAIN STRIP',
        parallaxFactor: 0.62,
        seamlessX: true,
      },
    },
  },
  {
    id: 'delft-porcelain',
    name: 'Delft Porcelain Mug',
    pitch: 'A glazed ceramic mug-knight vaults over roasted espresso beans and cracked saucers',
    materialTag: 'porcelain',
    source: 'cached',
    latencyMs: 1840,
    placeholder: true,
    manifest: {
      heroSilhouette: 'Glossy white-and-cobalt Delftware mug hero with gold-rimmed handle cape',
      poseList: ['idle', 'jump'],
      obstacleSet: ['Roasted espresso bean', 'Porcelain shard spike', 'Swirling steam wisp'],
      platformStyle: 'Hand-painted cobalt floral Delft tile blocks with kiln-glazed bevels',
      parallaxLayers: ['Warm porcelain studio shelf', 'Blue windmill ceramic tile mural'],
      palette: {
        primary: '#164E9F',
        secondary: '#60A5FA',
        accent: '#D97706',
        ink: '#0F2B5B',
        surface: '#F8FAFC',
        stickerBorder: '#FFFDF7',
      },
      antiPaletteMatte: '#FF00A8',
      stickerBorderPx: 6,
      prompts: {
        spriteSheet:
          '2D game sprite sheet on flat #FF00A8 matte background, 4x2 grid, glossy Dutch Delft blue porcelain hand-painted ceramic style with delicate cobalt floral glaze, hero mug idle, hero mug jump, roasted coffee bean, porcelain shard, steam curl, cobalt tile platform, golden teapot goal.',
        backdropStrip:
          'Seamless horizontal parallax backdrop strip, Dutch Delft blue ceramic tile mural with soft porcelain glaze highlights, windmills and tulip motifs, bright sunlit ceramic studio.',
        terrainStrip:
          'Seamless foreground strip of Delft porcelain saucer rims and cobalt floral tiles on flat #FF00A8 matte.',
      },
    },
    physics: {
      gravity: 1780,
      jumpVelocity: -670,
      moveSpeed: 330,
      airControl: 0.9,
      groundAccel: 2900,
      groundFriction: 0.86,
      maxFallSpeed: 920,
      coyoteTimeMs: 115,
      jumpBufferMs: 130,
      squashJump: [0.82, 1.24],
      squashLand: [1.26, 0.78],
      maxTiltRad: 0.2,
    },
    synth: {
      preset: 'porcelain',
      materialLabel: 'Glazed Porcelain · Ceramic Chime',
      baseFreqHz: 523.25,
      oscType: 'sine',
      harmonicRatio: 2.756,
      filterFreqHz: 4800,
      filterQ: 5.5,
      attackMs: 2,
      decayMs: 260,
      noiseMix: 0.08,
      detuneCents: 3,
      scale: [0, 2, 4, 7, 11, 12, 14],
    },
    assets: {
      referenceImage: {
        url: null,
        placeholder: true,
        label: 'REF PLACEHOLDER · DELFT MUG PHOTO',
      },
      spriteSheet: {
        url: null,
        keyedUrl: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · DELFT PORCELAIN SPRITE SHEET',
        matteColor: '#FF00A8',
        applyDieCutBorder: true,
        grid: { cols: 4, rows: 2 },
        regions: STANDARD_SHEET_REGIONS,
      },
      backdropStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · DELFT PARALLAX BACKDROP',
        parallaxFactor: 0.3,
        seamlessX: true,
      },
      terrainStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · DELFT TERRAIN STRIP',
        parallaxFactor: 0.65,
        seamlessX: true,
      },
    },
  },
  {
    id: 'comic-halftone',
    name: 'Halftone Comic Panel',
    pitch: 'A bold ink-outlined speedster blasts past Ben-Day pop-art zap traps',
    materialTag: 'comic',
    source: 'cached',
    latencyMs: 1960,
    placeholder: true,
    manifest: {
      heroSilhouette: 'Chunky golden-age comic mascot with thick black brush outlines and speed lines',
      poseList: ['idle', 'jump'],
      obstacleSet: ['ZAP spark orb', 'POW spiked bomb', 'Halftone slime glob'],
      platformStyle: 'Newsprint panel girders with cyan/yellow Ben-Day dots and heavy black drop-ink',
      parallaxLayers: ['Sunburst comic action sky', 'Halftone skyline panel rooftops'],
      palette: {
        primary: '#EF4444',
        secondary: '#FACC15',
        accent: '#06B6D4',
        ink: '#111827',
        surface: '#FEFCE8',
        stickerBorder: '#FFFBEB',
      },
      antiPaletteMatte: '#00FF66',
      stickerBorderPx: 6,
      prompts: {
        spriteSheet:
          '2D game sprite sheet on flat #00FF66 matte background, 4x2 grid, vintage silver-age pop-art comic panel style, bold black ink outlines, CMYK halftone dots, primary red yellow cyan palette, hero idle, hero jump, 3 comic hazards, girder platform tile, comic starburst trophy.',
        backdropStrip:
          'Seamless horizontal parallax backdrop strip, vintage pop-art comic book city rooftops with Ben-Day halftone dots, yellow-to-cyan newsprint sky.',
        terrainStrip:
          'Seamless foreground strip of comic panel borders and halftone street ledges on flat #00FF66 matte.',
      },
    },
    physics: {
      gravity: 1860,
      jumpVelocity: -705,
      moveSpeed: 350,
      airControl: 0.94,
      groundAccel: 3400,
      groundFriction: 0.8,
      maxFallSpeed: 960,
      coyoteTimeMs: 120,
      jumpBufferMs: 135,
      squashJump: [0.7, 1.38],
      squashLand: [1.4, 0.66],
      maxTiltRad: 0.28,
    },
    synth: {
      preset: 'comic',
      materialLabel: 'Halftone Pop · Punchy Brass Synth',
      baseFreqHz: 261.63,
      oscType: 'sawtooth',
      harmonicRatio: 1.5,
      filterFreqHz: 1900,
      filterQ: 4.0,
      attackMs: 3,
      decayMs: 145,
      noiseMix: 0.22,
      detuneCents: 12,
      scale: [0, 3, 5, 6, 7, 10, 12],
    },
    assets: {
      referenceImage: {
        url: null,
        placeholder: true,
        label: 'REF PLACEHOLDER · COMIC PANEL',
      },
      spriteSheet: {
        url: null,
        keyedUrl: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · COMIC HALFTONE SPRITE SHEET',
        matteColor: '#00FF66',
        applyDieCutBorder: true,
        grid: { cols: 4, rows: 2 },
        regions: STANDARD_SHEET_REGIONS,
      },
      backdropStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · COMIC PARALLAX BACKDROP',
        parallaxFactor: 0.34,
        seamlessX: true,
      },
      terrainStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · COMIC TERRAIN STRIP',
        parallaxFactor: 0.68,
        seamlessX: true,
      },
    },
  },
  {
    id: 'felt-patch',
    name: 'Felt Patch Swatch',
    pitch: 'A blanket-stitched wool patch buddy bounces over brass pins and button traps',
    materialTag: 'felt',
    source: 'cached',
    latencyMs: 1720,
    placeholder: true,
    manifest: {
      heroSilhouette: 'Plush hand-stitched wool felt mascot with embroidered button eyes and yarn trim',
      poseList: ['idle', 'jump'],
      obstacleSet: ['Red-head sewing pin', 'Tangled bobbin burr', 'Spiky brass button'],
      platformStyle: 'Layered olive-and-ochre stitched felt patches with cream whipstitch borders',
      parallaxLayers: ['Warm linen craft mat', 'Layered quilted felt hills'],
      palette: {
        primary: '#B45309',
        secondary: '#15803D',
        accent: '#DC2626',
        ink: '#3F2E21',
        surface: '#EFE7DA',
        stickerBorder: '#FAF3E3',
      },
      antiPaletteMatte: '#00F0FF',
      stickerBorderPx: 6,
      prompts: {
        spriteSheet:
          '2D game sprite sheet on flat #00F0FF matte background, 4x2 grid, tactile handcrafted wool felt craft patch style with visible whipstitch thread and fuzzy fabric grain, hero felt mascot idle, hero jump, sewing pin hazard, yarn burr, brass button, stitched felt platform tile, golden felt star goal.',
        backdropStrip:
          'Seamless horizontal parallax backdrop strip, layered stitched wool felt hills on warm oatmeal linen cloth, cozy macro studio lighting.',
        terrainStrip:
          'Seamless foreground strip of embroidered felt grass tufts and stitched patch borders on flat #00F0FF matte.',
      },
    },
    physics: {
      gravity: 1460,
      jumpVelocity: -615,
      moveSpeed: 300,
      airControl: 0.92,
      groundAccel: 2350,
      groundFriction: 0.85,
      maxFallSpeed: 760,
      coyoteTimeMs: 130,
      jumpBufferMs: 135,
      squashJump: [0.74, 1.32],
      squashLand: [1.38, 0.68],
      maxTiltRad: 0.24,
    },
    synth: {
      preset: 'felt',
      materialLabel: 'Stitched Felt · Warm Wool Marimba',
      baseFreqHz: 293.66,
      oscType: 'triangle',
      harmonicRatio: 3.0,
      filterFreqHz: 1150,
      filterQ: 1.4,
      attackMs: 9,
      decayMs: 220,
      noiseMix: 0.14,
      detuneCents: 4,
      scale: [0, 2, 4, 7, 9, 12, 14],
    },
    assets: {
      referenceImage: {
        url: null,
        placeholder: true,
        label: 'REF PLACEHOLDER · FELT PATCH SWATCH',
      },
      spriteSheet: {
        url: null,
        keyedUrl: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · FELT PATCH SPRITE SHEET',
        matteColor: '#00F0FF',
        applyDieCutBorder: true,
        grid: { cols: 4, rows: 2 },
        regions: STANDARD_SHEET_REGIONS,
      },
      backdropStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · FELT PARALLAX BACKDROP',
        parallaxFactor: 0.24,
        seamlessX: true,
      },
      terrainStrip: {
        url: null,
        placeholder: true,
        label: 'NB3 PLACEHOLDER · FELT TERRAIN STRIP',
        parallaxFactor: 0.58,
        seamlessX: true,
      },
    },
  },
];

export function cloneStylePack(pack: StylePack): StylePack {
  return structuredClone(pack);
}
