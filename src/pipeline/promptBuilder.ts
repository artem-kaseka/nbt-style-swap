import type {
  NeonPlanResult,
  SpriteId,
  SpriteRegion,
} from '../neon/types.ts';
import type { Nb3PromptSpec, Nb3StylePromptBundle } from './types.ts';

export const MAX_ANCHOR_CHAIN_DEPTH = 2;

export const DEFAULT_SPRITE_GRID = { cols: 4, rows: 2 } as const;

/**
 * Standardized 4x2 grid layout for NB3 sprite sheets:
 * Row 0: hero_idle | hero_jump | hazard_1 | hazard_2
 * Row 1: hazard_3  | platform_tile | goal_totem | (matte calibration square)
 */
export const DEFAULT_SPRITE_REGIONS: Readonly<Record<SpriteId, SpriteRegion>> = {
  hero_idle: { x: 0.0, y: 0.0, w: 0.25, h: 0.5 },
  hero_jump: { x: 0.25, y: 0.0, w: 0.25, h: 0.5 },
  hazard_1: { x: 0.5, y: 0.0, w: 0.25, h: 0.5 },
  hazard_2: { x: 0.75, y: 0.0, w: 0.25, h: 0.5 },
  hazard_3: { x: 0.0, y: 0.5, w: 0.25, h: 0.5 },
  platform_tile: { x: 0.25, y: 0.5, w: 0.25, h: 0.5 },
  goal_totem: { x: 0.5, y: 0.5, w: 0.25, h: 0.5 },
};

export interface BuildStylePromptsOptions {
  /** Include optional 3rd NB3 call for seamless terrain/foreground strip (default true -> 3 calls, false -> 2 calls) */
  includeTerrainStrip?: boolean;
  /** Reference anchor ID (original dropped image; never chain > 2 edits!) */
  referenceAnchorId?: string;
  referenceAnchorPath?: string;
  anchorChainDepth?: number;
  /** Base URL prefix (default '/assets') */
  publicBaseUrl?: string;
  /** Disk path prefix relative to project root (default 'assets') */
  diskBaseDir?: string;
}

/**
 * Enforces the standing rule: never chain more than 2 full-frame NB3 edits without
 * re-anchoring to the original dropped reference image.
 */
export function assertValidAnchorChainDepth(depth: number): void {
  if (depth < 0 || depth > MAX_ANCHOR_CHAIN_DEPTH) {
    throw new Error(
      `Invalid NB3 anchorChainDepth=${depth}. Standing rule prohibits chaining > ${MAX_ANCHOR_CHAIN_DEPTH} full-frame edits without re-anchoring to the original reference.`,
    );
  }
}

/**
 * Builds 2-3 synchronized NB3 generation specs per style:
 *   1. `spriteSheet` (1536x768, 4x2 uniform grid on Neon's anti-palette solid matte color)
 *   2. `backdropStrip` (1792x768, seamless horizontally-tileable panoramic parallax strip)
 *   3. `terrainStrip` (optional, 1536x384, seamless tileable foreground/ground strip)
 */
export function buildStyleNb3Specs(
  plan: NeonPlanResult,
  options: BuildStylePromptsOptions = {},
): Nb3StylePromptBundle {
  const includeTerrainStrip = options.includeTerrainStrip ?? true;
  const anchorChainDepth = options.anchorChainDepth ?? 1;
  assertValidAnchorChainDepth(anchorChainDepth);

  const publicBase = (options.publicBaseUrl ?? '/assets').replace(/\/$/, '');
  const diskBase = (options.diskBaseDir ?? 'assets').replace(/\/$/, '');
  const styleDir = `styles/${plan.styleId}`;
  const referenceAnchorId =
    options.referenceAnchorId ?? `ref-${plan.styleId}`;
  const referenceAnchorPath =
    options.referenceAnchorPath ??
    `${diskBase}/references/${plan.styleId}.png`;

  const negativePrompt = [
    ...plan.artDirection.negativeConstraints,
    'blurry edges',
    'watermark',
    'signature',
    'text captions',
    'grid divider lines',
  ].join(', ');

  const spriteSheet: Nb3PromptSpec = {
    id: `${plan.styleId}__spriteSheet`,
    category: 'style',
    styleId: plan.styleId,
    slot: 'spriteSheet',
    label: `NB3 SPRITE SHEET: ${plan.displayName.toUpperCase()}`,
    outputPath: `${diskBase}/${styleDir}/sheet.png`,
    publicUrl: `${publicBase}/${styleDir}/sheet.png`,
    keyedOutputPath: `${diskBase}/${styleDir}/sheet-keyed.png`,
    keyedPublicUrl: `${publicBase}/${styleDir}/sheet-keyed.png`,
    width: 1536,
    height: 768,
    aspectRatio: '2:1',
    prompt: plan.manifest.prompts.spriteSheet,
    negativePrompt,
    matteColor: plan.manifest.antiPaletteMatte,
    stickerBorderPx: plan.manifest.stickerBorderPx,
    outlineColor: plan.manifest.palette.ink,
    referenceAnchorId,
    referenceAnchorPath,
    anchorChainDepth,
    placeholder: true,
    requiresCutout: true,
    cutoutMode: 'sticker',
  };

  const backdropStrip: Nb3PromptSpec = {
    id: `${plan.styleId}__backdropStrip`,
    category: 'style',
    styleId: plan.styleId,
    slot: 'backdropStrip',
    label: `NB3 PARALLAX BACKDROP: ${plan.displayName.toUpperCase()}`,
    outputPath: `${diskBase}/${styleDir}/backdrop.png`,
    publicUrl: `${publicBase}/${styleDir}/backdrop.png`,
    width: 1792,
    height: 768,
    aspectRatio: '21:9',
    prompt: plan.manifest.prompts.backdropStrip,
    negativePrompt:
      'characters, sprites, game HUD, text, visible vertical seam, watermark',
    referenceAnchorId,
    referenceAnchorPath,
    anchorChainDepth,
    placeholder: true,
    requiresCutout: false,
  };

  const specs: Nb3PromptSpec[] = [spriteSheet, backdropStrip];
  let terrainStrip: Nb3PromptSpec | undefined;

  if (includeTerrainStrip) {
    terrainStrip = {
      id: `${plan.styleId}__terrainStrip`,
      category: 'style',
      styleId: plan.styleId,
      slot: 'terrainStrip',
      label: `NB3 TERRAIN STRIP: ${plan.displayName.toUpperCase()}`,
      outputPath: `${diskBase}/${styleDir}/terrain.png`,
      publicUrl: `${publicBase}/${styleDir}/terrain.png`,
      width: 1536,
      height: 384,
      aspectRatio: '4:1',
      prompt:
        plan.manifest.prompts.terrainStrip ??
        `Wide seamless horizontally tileable ground terrain strip matching ${plan.displayName}.`,
      negativePrompt:
        'characters, vertical seams, text, floating UI, watermark',
      referenceAnchorId,
      referenceAnchorPath,
      anchorChainDepth,
      placeholder: true,
      requiresCutout: false,
    };
    specs.push(terrainStrip);
  }

  return {
    styleId: plan.styleId,
    callCount: includeTerrainStrip ? 3 : 2,
    specs,
    spriteSheet,
    backdropStrip,
    terrainStrip,
  };
}

/**
 * NB3 prompt specs for UI framing surfaces (cabinet bezel, glowing dropzone slot,
 * end-card trophy visual) and original demo reference cards.
 * Every visual surface is authored for NB3 rather than procedural canvas fills.
 */
export function buildUiAndReferenceNb3Specs(
  publicBaseUrl = '/assets',
  diskBaseDir = 'assets',
): Nb3PromptSpec[] {
  const pub = publicBaseUrl.replace(/\/$/, '');
  const disk = diskBaseDir.replace(/\/$/, '');

  return [
    // --- UI Surfaces & Framing (Cabinet / Dropzone / End Card) ---
    {
      id: 'ui__cabinetFrame',
      category: 'ui',
      styleId: 'ui',
      slot: 'cabinetFrame',
      label: 'NB3 CABINET FRAME BEZEL',
      outputPath: `${disk}/ui/cabinet-frame.png`,
      publicUrl: `${pub}/ui/cabinet-frame.png`,
      keyedOutputPath: `${disk}/ui/cabinet-frame-keyed.png`,
      keyedPublicUrl: `${pub}/ui/cabinet-frame-keyed.png`,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      prompt: [
        'Tactile boutique desktop micro-arcade cabinet frame viewed straight-on in crisp studio lighting.',
        'Warm brushed walnut side cheeks, satin cream powder-coated metal bezel, subtle brass rivets, tactile recessed marquee rail along the top, and an angled brushed-steel lower control deck with a glowing cyan-amber cartridge drop-slot.',
        'CENTER SCREEN WINDOW: a clean sharp-cornered 16:9 rectangular cutout filling 72% of the upper-center frame, filled 100% with flat unshaded chroma solid #00ff3b so a live 60fps HTML5 game canvas mounts seamlessly behind the frame.',
        'Rich physical studio craft, subtle chamfered edges, zero text or logos printed on the cabinet, zero green spill onto the frame bezel.',
      ].join('\n'),
      negativePrompt:
        'text, logos, brand names, game characters inside the screen window, crooked perspective, green color cast on wood',
      matteColor: '#00ff3b',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: true,
      cutoutMode: 'window',
    },
    {
      id: 'ui__dropzoneCard',
      category: 'ui',
      styleId: 'ui',
      slot: 'dropzoneCard',
      label: 'NB3 GLOWING DROPZONE SLOT',
      outputPath: `${disk}/ui/dropzone-slot.png`,
      publicUrl: `${pub}/ui/dropzone-slot.png`,
      width: 1024,
      height: 384,
      aspectRatio: '8:3',
      prompt: [
        'Close-up straight-on product shot of a tactile illuminated arcade cartridge & moodboard drop-slot faceplate.',
        'Satin dark anodized aluminum housing with a warm luminous amber-and-cyan recessed light channel, precision milled chamfer, magnetic brass guide rails, and subtle micro-knurled grip accents.',
        'Full-bleed opaque UI surface plate, zero text or letters so crisp kinetic overlay typography sits on top.',
      ].join('\n'),
      negativePrompt: 'text, letters, numbers, blurry, low contrast, watermark',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },
    {
      id: 'ui__endCardBackdrop',
      category: 'ui',
      styleId: 'ui',
      slot: 'endCardBackdrop',
      label: 'NB3 END CARD BACKDROP',
      outputPath: `${disk}/ui/end-card.png`,
      publicUrl: `${pub}/ui/end-card.png`,
      width: 1920,
      height: 1080,
      aspectRatio: '16:9',
      prompt: [
        'High-impact editorial tabletop hero shot for a game finale end card, dramatic dark indigo-slate studio backdrop with warm golden spotlight sweep.',
        'Arranged cleanly along the bottom third like physical die-cut art artifacts: a hand-painted Delft blue porcelain teacup, a vintage halftone comic book corner, a stitched mustard wool felt swatch, and a blue ballpoint pen on cream notebook paper, all radiating energetic tactile craft.',
        'Upper 60% remains clean dramatic atmospheric dark gradient space with subtle warm studio bokeh so bold kinetic HyperFrames title typography pops with maximum contrast.',
        'Zero printed text, zero watermarks, ultra-crisp 4K macro craft photography meets graphic art direction.',
      ].join('\n'),
      negativePrompt:
        'text, letters, logos, cluttered upper half, washed-out contrast, watermark',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },

    // --- Original Reference Input Plates (so demo never depends on third-party copyrighted photos) ---
    {
      id: 'ref-ballpoint-doodle',
      category: 'reference',
      styleId: 'ballpoint-doodle',
      slot: 'referenceImage',
      label: 'REF CARD: BALLPOINT DOODLE',
      outputPath: `${disk}/references/ballpoint-doodle.png`,
      publicUrl: `${pub}/references/ballpoint-doodle.png`,
      width: 768,
      height: 768,
      aspectRatio: '1:1',
      prompt: [
        'Overhead macro photograph of an open spiral-bound cream lined notebook page covered in lively blue Bic ballpoint pen doodles of a tiny coffee cup hero, stars, clouds, and yellow highlighter accent stripes, with a blue ballpoint pen resting on the margin.',
        'Original handcrafted sketchbook aesthetic, crisp paper grain, bright natural desk light, zero legible brand logos.',
      ].join('\n'),
      negativePrompt: 'brand logos, copyrighted characters, blurry, dark moody lighting',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },
    {
      id: 'ref-delft-porcelain',
      category: 'reference',
      styleId: 'delft-porcelain',
      slot: 'referenceImage',
      label: 'REF CARD: DELFT PORCELAIN MUG',
      outputPath: `${disk}/references/delft-porcelain.png`,
      publicUrl: `${pub}/references/delft-porcelain.png`,
      width: 768,
      height: 768,
      aspectRatio: '1:1',
      prompt: [
        'Crisp studio macro product photograph of a single handcrafted Dutch Delftware glazed white porcelain coffee mug painted with intricate cobalt-blue windmills, tulips, and delicate scrollwork, subtle gold rim trim, resting on a clean linen tabletop in soft daylight.',
        'Original artisan ceramic piece, vivid cobalt-and-white glaze specular highlights, zero text or brand stamps.',
      ].join('\n'),
      negativePrompt: 'text, logos, clutter, dark shadows, plastic look',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },
    {
      id: 'ref-comic-halftone',
      category: 'reference',
      styleId: 'comic-halftone',
      slot: 'referenceImage',
      label: 'REF CARD: SILVER-AGE COMIC PANEL',
      outputPath: `${disk}/references/comic-halftone.png`,
      publicUrl: `${pub}/references/comic-halftone.png`,
      width: 768,
      height: 768,
      aspectRatio: '1:1',
      prompt: [
        'Original 1960s silver-age comic book action panel printed on warm vintage newsprint paper: bold India ink skyline, crimson-and-yellow geometric starburst, expressive Ben-Day halftone dots, cyan-magenta print texture, zero speech bubble text and zero copyrighted superheroes.',
        'Vibrant graphic pop-art printcraft, crisp newsprint fiber detail.',
      ].join('\n'),
      negativePrompt:
        'copyrighted characters, marvel, dc, readable words, text bubbles, 3D render',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },
    {
      id: 'ref-felt-patch',
      category: 'reference',
      styleId: 'felt-patch',
      slot: 'referenceImage',
      label: 'REF CARD: STITCHED FELT PATCH',
      outputPath: `${disk}/references/felt-patch.png`,
      publicUrl: `${pub}/references/felt-patch.png`,
      width: 768,
      height: 768,
      aspectRatio: '1:1',
      prompt: [
        'Overhead studio macro photograph of handcrafted wool felt craft swatches layered on oatmeal linen: mustard ochre, deep teal, and berry crimson merino felt shapes bordered with chunky cream embroidery blanket-stitching, wooden buttons, and coiled cotton thread.',
        'Rich fuzzy wool fibers, cozy diffused daylight, zero text.',
      ].join('\n'),
      negativePrompt: 'text, logos, smooth plastic, blurry',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },
    {
      id: 'ref-desk-platformer',
      category: 'reference',
      styleId: 'desk-platformer',
      slot: 'referenceImage',
      label: 'REF CARD: STUDIO DESK PHOTO',
      outputPath: `${disk}/references/desk-platformer.png`,
      publicUrl: `${pub}/references/desk-platformer.png`,
      width: 1024,
      height: 576,
      aspectRatio: '16:9',
      prompt: [
        'Clean side-elevation photograph of a tidy sunlit wooden creative desk arranged at distinct vertical heights: a compact mechanical keyboard on the left, a thick hardcover sketchbook stack in the middle, a ceramic mug coaster, and a brass desk lamp base on the right.',
        'Clear horizontal platform silhouettes suitable for Desk Platformer vision parsing, warm daylight, zero brand logos.',
      ].join('\n'),
      negativePrompt: 'brand logos, messy cables, extreme perspective distortion',
      anchorChainDepth: 0,
      placeholder: true,
      requiresCutout: false,
    },
  ];
}
