import {
  extractDominantPalette,
  hexToLab,
  normalizeHex,
  pickAntiPaletteMatte,
} from './antiPalette.ts';
import {
  buildManifestForPreset,
  createStandardMicroLevel,
  CURATED_STYLE_PRESETS,
  resolveStyleAlias,
  type CuratedStylePreset,
} from './presets.ts';
import type {
  ArtDirectionSpec,
  DeskVisionInput,
  HazardDef,
  LevelDefinition,
  NeonPlanInput,
  NeonPlanResult,
  PlatformRect,
  StyleManifest,
  StylePalette,
  StylePhysics,
  StyleSynthProfile,
  SynthPresetId,
} from './types.ts';

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

export function slugifyStyleId(raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 42);
  return slug || 'custom-style';
}

function matchPreset(input: NeonPlanInput): CuratedStylePreset | null {
  if (input.styleIdHint) {
    const resolved = resolveStyleAlias(input.styleIdHint);
    if (CURATED_STYLE_PRESETS[resolved]) {
      return CURATED_STYLE_PRESETS[resolved];
    }
  }
  if (input.mode === 'desk') {
    return CURATED_STYLE_PRESETS['desk-platformer'];
  }

  const refHaystack = `${input.styleIdHint ?? ''} ${input.referenceName ?? ''}`.toLowerCase();
  const fullHaystack = `${refHaystack} ${input.pitch}`.toLowerCase();

  let bestPreset: CuratedStylePreset | null = null;
  let bestScore = 0;

  for (const preset of Object.values(CURATED_STYLE_PRESETS)) {
    let score = 0;
    if (fullHaystack.includes(preset.styleId)) score += 10;
    for (const kw of preset.keywords) {
      if (refHaystack.includes(kw)) score += 4;
      else if (fullHaystack.includes(kw)) score += 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestPreset = preset;
    }
  }

  // Require >= 4 so a single generic pitch word (e.g. "paper" in "origami paper")
  // synthesizes a bespoke custom style instead of hijacking a demo preset.
  return bestScore >= 4 ? bestPreset : null;
}

function inferMaterialTag(text: string): SynthPresetId {
  const lower = text.toLowerCase();
  if (/(porcelain|ceramic|mug|china|glass|tile|pottery|delft|vase)/.test(lower)) {
    return 'porcelain';
  }
  if (/(comic|halftone|manga|pop|poster|arcade|neon|retro|zine)/.test(lower)) {
    return 'comic';
  }
  if (/(felt|wool|fabric|cloth|stitch|plush|knit|yarn|quilt|patch)/.test(lower)) {
    return 'felt';
  }
  if (/(pen|ink|doodle|sketch|paper|pencil|notebook|chalk|charcoal)/.test(lower)) {
    return 'ballpoint';
  }
  return 'custom';
}

function derivePaletteFromColors(colors: string[]): StylePalette {
  const normalized = colors.map(normalizeHex);
  const withLuma = normalized.map((hex) => ({ hex, lab: hexToLab(hex) }));
  const sortedByLightness = [...withLuma].sort((a, b) => a.lab.l - b.lab.l);
  const sortedByChroma = [...withLuma].sort((a, b) => {
    const ca = Math.hypot(a.lab.a, a.lab.b);
    const cb = Math.hypot(b.lab.a, b.lab.b);
    return cb - ca;
  });

  const primary = sortedByChroma[0]?.hex ?? '#2563eb';
  const secondary = sortedByChroma[1]?.hex ?? '#f59e0b';
  const accent = sortedByChroma[2]?.hex ?? '#e11d48';
  const ink = sortedByLightness[0]?.lab.l < 35 ? sortedByLightness[0].hex : '#1b1e28';
  const surface =
    sortedByLightness[sortedByLightness.length - 1]?.lab.l > 72
      ? sortedByLightness[sortedByLightness.length - 1].hex
      : '#f7f3ea';

  return {
    primary,
    secondary,
    accent,
    ink,
    surface,
    stickerBorder: '#f7f1e3',
  };
}

function synthesizePhysicsForMaterial(material: SynthPresetId): StylePhysics {
  if (material === 'porcelain') return { ...CURATED_STYLE_PRESETS['delft-porcelain'].physics };
  if (material === 'comic') return { ...CURATED_STYLE_PRESETS['comic-halftone'].physics };
  if (material === 'felt') return { ...CURATED_STYLE_PRESETS['felt-patch'].physics };
  if (material === 'ballpoint') return { ...CURATED_STYLE_PRESETS['ballpoint-doodle'].physics };
  return { ...CURATED_STYLE_PRESETS['desk-platformer'].physics };
}

function synthesizeSynthForMaterial(
  material: SynthPresetId,
  displayName: string,
): StyleSynthProfile {
  if (material === 'porcelain') return { ...CURATED_STYLE_PRESETS['delft-porcelain'].synth };
  if (material === 'comic') return { ...CURATED_STYLE_PRESETS['comic-halftone'].synth };
  if (material === 'felt') return { ...CURATED_STYLE_PRESETS['felt-patch'].synth };
  if (material === 'ballpoint') return { ...CURATED_STYLE_PRESETS['ballpoint-doodle'].synth };
  return {
    ...CURATED_STYLE_PRESETS['desk-platformer'].synth,
    materialLabel: `${displayName} Synth`,
  };
}

function buildSynchronizedPrompts(
  manifest: StyleManifest,
  artDirection: ArtDirectionSpec,
  displayName: string,
  referenceHint?: string,
): { spriteSheet: string; backdropStrip: string; terrainStrip: string } {
  const anchorClause = referenceHint
    ? `Anchored strictly to the dropped reference image "${referenceHint}" (transfer its exact palette, brushwork, surface texture, and material craft; never copy copyrighted logos).`
    : `Original handcrafted "${displayName}" visual style.`;

  const styleLock = [
    `STYLE LOCK: ${artDirection.medium}.`,
    `LINE WEIGHT: ${artDirection.lineWeight}.`,
    `SHADING: ${artDirection.shading}.`,
    `TEXTURE: ${artDirection.surfaceTexture}.`,
    `LIGHTING: ${artDirection.lighting}.`,
    `PALETTE RULES: ${artDirection.paletteRules}.`,
  ].join(' ');

  const negative = `STRICT AVOID: ${artDirection.negativeConstraints.join('; ')}.`;

  const spriteSheet = [
    `Structured 2D game sprite sheet arranged in an exact 4-column by 2-row uniform grid (8 equal cells with generous margin inside every cell, ZERO grid lines, ZERO text labels).`,
    anchorClause,
    styleLock,
    `BACKGROUND MATTE: 100% flat, uniform, unshaded solid chroma color ${manifest.antiPaletteMatte} across the entire canvas behind every sprite — absolutely no gradients, no vignette, no floor shadows, no ambient occlusion on the matte color.`,
    `CELL LAYOUT (left-to-right, top-to-bottom):`,
    `Row 1 Col 1: HERO IDLE — ${manifest.heroSilhouette}, centered side-view ready stance facing right.`,
    `Row 1 Col 2: HERO JUMP — same hero mid-leap facing right with expressive dynamic upward pose.`,
    `Row 1 Col 3: HAZARD 1 — ${manifest.obstacleSet[0]}, bold readable compact silhouette.`,
    `Row 1 Col 4: HAZARD 2 — ${manifest.obstacleSet[1]}, bold readable compact silhouette.`,
    `Row 2 Col 1: HAZARD 3 — ${manifest.obstacleSet[2]}, bold readable compact silhouette.`,
    `Row 2 Col 2: PLATFORM BLOCK — ${manifest.platformStyle}, clean horizontal side-scroller tile segment with flat top landing edge.`,
    `Row 2 Col 3: GOAL TOTEM — ${artDirection.goalTotemDescription}, iconic vertical finish beacon.`,
    `Row 2 Col 4: LEAVE COMPLETELY EMPTY solid ${manifest.antiPaletteMatte} matte calibration square.`,
    `Every sprite has a crisp self-contained silhouette so clean die-cut sticker extraction works flawlessly.`,
    negative,
  ].join('\n');

  const backdropStrip = [
    `Ultra-wide seamless panoramic 2D side-scroller parallax backdrop strip (21:9 aspect ratio), designed to tile horizontally from left edge to right edge with zero visible seam.`,
    anchorClause,
    styleLock,
    `SCENE: ${artDirection.backdropTheme}.`,
    `DEPTH LAYERS: ${manifest.parallaxLayers.join(' | ')}.`,
    `Keep lower foreground uncluttered and moderate contrast so die-cut foreground sprites pop sharply during fast 60fps platforming.`,
    `Opaque rich full-bleed artwork (no chroma matte background, no characters, no UI text).`,
    negative,
  ].join('\n');

  const terrainStrip = [
    `Wide seamless horizontally-tileable 2D platformer ground & foreground terrain strip.`,
    anchorClause,
    styleLock,
    `TERRAIN: ${artDirection.terrainTheme}. Flat walkable top surface along the upper third with rich tactile edge trim matching ${manifest.platformStyle}.`,
    `Opaque full-bleed seamless left-to-right tile strip, zero characters, zero text.`,
    negative,
  ].join('\n');

  return { spriteSheet, backdropStrip, terrainStrip };
}

/**
 * Gemini Neon Planner:
 * Converts a one-line pitch + optional dropped reference image into a fully synchronized
 * StyleManifest, anti-palette solid matte color, LevelDefinition JSON, physics tuning,
 * and Web Audio synth timbre profile.
 */
export async function planStyleFromPitch(
  input: NeonPlanInput,
): Promise<NeonPlanResult> {
  const t0 = nowMs();

  // 1. Optional pluggable external Neon LLM adapter (never reads ~/.config/gemini-api/config.yaml)
  if (input.llmAdapter) {
    const external = await input.llmAdapter.plan(input);
    if (external && external.manifest && external.physics && external.synth && external.level && external.artDirection && external.antiPalette) {
      return {
        styleId: external.styleId ?? slugifyStyleId(input.styleIdHint || input.pitch),
        displayName: external.displayName ?? input.pitch.slice(0, 36),
        pitch: input.pitch,
        materialTag: external.materialTag ?? 'custom',
        manifest: external.manifest,
        artDirection: external.artDirection,
        antiPalette: external.antiPalette,
        physics: external.physics,
        synth: external.synth,
        level: external.level,
        latencyMs: Number((nowMs() - t0).toFixed(2)),
        source: 'llm-neon',
      };
    }
  }

  // 2. Check curated high-craft Neon presets (exact match for demo styles or keyword match)
  const matched = matchPreset(input);
  if (matched) {
    const { manifest, antiPalette } = buildManifestForPreset(matched);

    // If a custom dropped image sample was provided in live mode, refine palette & anti-palette while preserving craft
    if (input.referenceSample && !input.styleIdHint) {
      const extracted = extractDominantPalette(
        input.referenceSample.data,
        input.referenceSample.width,
        input.referenceSample.height,
        5,
      );
      if (extracted.length >= 3) {
        manifest.palette = {
          ...manifest.palette,
          primary: extracted[0],
          secondary: extracted[1],
          accent: extracted[2],
        };
        const refinedAnti = pickAntiPaletteMatte(Object.values(manifest.palette));
        manifest.antiPaletteMatte = refinedAnti.hex;
        manifest.prompts = buildSynchronizedPrompts(
          manifest,
          matched.artDirection,
          matched.displayName,
          input.referenceName,
        );
        return {
          styleId: matched.styleId,
          displayName: matched.displayName,
          pitch: input.pitch || matched.pitch,
          materialTag: matched.materialTag,
          manifest,
          artDirection: { ...matched.artDirection },
          antiPalette: refinedAnti,
          physics: { ...matched.physics },
          synth: { ...matched.synth },
          level: structuredClone(matched.level),
          latencyMs: Number((nowMs() - t0).toFixed(2)),
          source: 'preset',
        };
      }
    }

    manifest.prompts = buildSynchronizedPrompts(
      manifest,
      matched.artDirection,
      matched.displayName,
      input.referenceName ?? matched.displayName,
    );

    return {
      styleId: matched.styleId,
      displayName: matched.displayName,
      pitch: input.pitch || matched.pitch,
      materialTag: matched.materialTag,
      manifest,
      artDirection: { ...matched.artDirection },
      antiPalette,
      physics: { ...matched.physics },
      synth: { ...matched.synth },
      level: structuredClone(matched.level),
      latencyMs: Number((nowMs() - t0).toFixed(2)),
      source: 'preset',
    };
  }

  // 3. Dynamic Neon synthesis for any arbitrary dropped moodboard image + custom pitch
  const extractedPaletteHexes = input.referencePaletteHexes?.length
    ? input.referencePaletteHexes
    : input.referenceSample
      ? extractDominantPalette(
          input.referenceSample.data,
          input.referenceSample.width,
          input.referenceSample.height,
          5,
        )
      : ['#2563eb', '#f59e0b', '#e11d48', '#18181b', '#f8f5ef'];

  const palette = derivePaletteFromColors(extractedPaletteHexes);
  const antiPalette = pickAntiPaletteMatte(Object.values(palette));

  const cleanPitch =
    input.pitch.trim() ||
    (input.referenceName
      ? `A miniature hero springs across a world re-skinned from ${input.referenceName}`
      : 'A nimble miniature hero leaps across a bespoke tactile diorama');

  const displayName = input.referenceName
    ? input.referenceName.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' ').trim()
    : cleanPitch.split(/\s+/).slice(0, 4).join(' ');

  const styleId = slugifyStyleId(input.styleIdHint || displayName || cleanPitch);
  const materialTag = inferMaterialTag(`${cleanPitch} ${input.referenceName ?? ''}`);

  const artDirection: ArtDirectionSpec = {
    medium: `Tactile handcrafted 2D game art inspired by "${displayName}" (${cleanPitch})`,
    lineWeight: `Consistent 3px dark contour (${palette.ink}) with crisp readable silhouettes`,
    shading: `Style-locked graphic shading matching the dropped reference's exact surface finish`,
    surfaceTexture: `Authentic material grain derived directly from the dropped reference image`,
    lighting: `Clean studio directional light with crisp rim separation and zero background bleed`,
    paletteRules: `Dominant ${palette.primary}, secondary ${palette.secondary}, accent ${palette.accent}, dark ink ${palette.ink}, surface ${palette.surface}`,
    negativeConstraints: [
      'no cast shadows on the matte background',
      'no grid borders or text labels inside sprites',
      'no photographic background clutter in the sprite sheet',
    ],
    goalTotemDescription: `Ornate glowing trophy totem crafted in the exact material of "${displayName}"`,
    backdropTheme: `Seamless panoramic 2D world sculpted in the exact visual language of "${displayName}"`,
    terrainTheme: `Seamless tactile ground strip built from the signature material of "${displayName}"`,
  };

  const manifest: StyleManifest = {
    heroSilhouette: `Expressive miniature hero crafted from "${displayName}" materials (${cleanPitch})`,
    poseList: ['idle', 'jump'],
    obstacleSet: [
      `Rolling miniature prop hazard inspired by ${displayName}`,
      `Floating spiky craft-shard hazard in ${palette.accent}`,
      `Bouncing heavy relic obstacle matching ${displayName}`,
    ],
    platformStyle: `Chunky flat-topped platform blocks built from ${displayName} textures with ${palette.ink} edge trim`,
    parallaxLayers: [
      `Soft atmospheric ${palette.surface} sky inspired by ${displayName}`,
      `Mid-distance panoramic silhouette landmarks in ${palette.primary} and ${palette.secondary}`,
      `Foreground tactile ledge detail with ${palette.accent} highlights`,
    ],
    palette,
    antiPaletteMatte: antiPalette.hex,
    stickerBorderPx: 6,
    prompts: {
      spriteSheet: '',
      backdropStrip: '',
      terrainStrip: '',
    },
  };

  manifest.prompts = buildSynchronizedPrompts(
    manifest,
    artDirection,
    displayName,
    input.referenceName,
  );

  const physics = synthesizePhysicsForMaterial(materialTag);
  const synth = synthesizeSynthForMaterial(materialTag, displayName);
  const level = createStandardMicroLevel(`${styleId}-lvl`, `${displayName} Stage`);

  return {
    styleId,
    displayName,
    pitch: cleanPitch,
    materialTag,
    manifest,
    artDirection,
    antiPalette,
    physics,
    synth,
    level,
    latencyMs: Number((nowMs() - t0).toFixed(2)),
    source: 'heuristic-neon',
  };
}

/**
 * Desk Platformer Stretch Mode:
 * Converts Neon vision-detected desk objects (keyboard, notebook, monitor stand, mug coaster)
 * into a validated, playable `LevelDefinition` JSON with guaranteed spawn, goal pad,
 * and reachable jump gaps.
 */
export function planDeskLevelFromVision(input: DeskVisionInput): LevelDefinition {
  const width = Math.max(960, Math.round(input.targetWidth ?? 2400));
  const height = Math.max(480, Math.round(input.targetHeight ?? 600));
  const srcW = input.normalizedCoords ? 1 : Math.max(1, input.imageWidth ?? width);
  const srcH = input.normalizedCoords ? 1 : Math.max(1, input.imageHeight ?? height);

  const scaleX = (v: number) => Math.round((v / srcW) * width);
  const scaleY = (v: number) => Math.round((v / srcH) * height);

  const platforms: PlatformRect[] = [];
  const rawSorted = [...(input.platforms ?? [])]
    .filter((p) => (p.confidence ?? 1) >= 0.35 && p.w > 0 && p.h > 0)
    .sort((a, b) => a.x - b.x);

  for (let i = 0; i < rawSorted.length; i++) {
    const p = rawSorted[i];
    const x = Math.max(0, Math.min(width - 80, scaleX(p.x)));
    const y = Math.max(140, Math.min(height - 32, scaleY(p.y)));
    const w = Math.max(84, Math.min(width - x, scaleX(p.w)));
    const h = Math.max(24, Math.min(height - y, scaleY(p.h)));
    platforms.push({
      id: p.label ? `desk-${slugifyStyleId(p.label)}-${i}` : `desk-plat-${i + 1}`,
      x,
      y,
      w,
      h,
      kind: p.kind ?? (y >= height - 130 ? 'solid' : 'oneway'),
    });
  }

  // Ensure there is always a safe starting desk surface & goal pad
  if (platforms.length === 0) {
    return createStandardMicroLevel(
      `desk-${slugifyStyleId(input.deskName ?? 'photo')}`,
      input.deskName ? `Desk: ${input.deskName}` : 'Desk Platformer',
    );
  }

  const hasStartDeck = platforms.some((p) => p.x <= 140 && p.x + p.w >= 160);
  if (!hasStartDeck) {
    platforms.unshift({
      id: 'desk-start-edge',
      x: 0,
      y: height - 110,
      w: 280,
      h: 110,
      kind: 'solid',
    });
  }

  // Clamp excessive horizontal gaps (> 230px) by inserting an intermediate coaster ledge
  const byX = [...platforms].sort((a, b) => a.x - b.x);
  const bridges: PlatformRect[] = [];
  for (let i = 0; i < byX.length - 1; i++) {
    const cur = byX[i];
    const next = byX[i + 1];
    const gap = next.x - (cur.x + cur.w);
    if (gap > 230) {
      const steps = Math.ceil(gap / 210) - 1;
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        bridges.push({
          id: `desk-coaster-bridge-${i}-${s}`,
          x: Math.round(cur.x + cur.w + gap * t - 65),
          y: Math.round(cur.y + (next.y - cur.y) * t),
          w: 130,
          h: 28,
          kind: 'oneway',
        });
      }
    }
  }
  platforms.push(...bridges);

  const rightmost = platforms.reduce((best, p) =>
    p.x + p.w > best.x + best.w ? p : best,
  );
  rightmost.kind = 'goal_pad';

  const firstPlat = platforms.reduce((best, p) => (p.x < best.x ? p : best));
  const spawn = input.spawn
    ? { x: scaleX(input.spawn.x), y: scaleY(input.spawn.y) }
    : { x: firstPlat.x + 64, y: Math.max(80, firstPlat.y - 72) };

  const goal = input.goal
    ? {
        x: scaleX(input.goal.x),
        y: scaleY(input.goal.y),
        w: Math.max(56, scaleX(input.goal.w)),
        h: Math.max(72, scaleY(input.goal.h)),
      }
    : {
        x: Math.max(rightmost.x + 16, rightmost.x + rightmost.w - 110),
        y: Math.max(60, rightmost.y - 96),
        w: 72,
        h: 96,
      };

  const sprites: ReadonlyArray<'hazard_1' | 'hazard_2' | 'hazard_3'> = [
    'hazard_1',
    'hazard_2',
    'hazard_3',
  ];
  const hazards: HazardDef[] = (input.hazards ?? []).map((h, i) => ({
    id: h.label ? `desk-hz-${slugifyStyleId(h.label)}-${i}` : `desk-hz-${i + 1}`,
    x: Math.max(180, Math.min(width - 120, scaleX(h.x))),
    y: Math.max(80, Math.min(height - 64, scaleY(h.y))),
    w: Math.max(32, Math.min(72, scaleX(h.w))),
    h: Math.max(32, Math.min(72, scaleY(h.h))),
    sprite: h.sprite ?? sprites[i % sprites.length],
    patrol: { axis: 'x', range: 48, speed: 1.6, phase: i * 0.8 },
  }));

  return {
    id: `desk-${slugifyStyleId(input.deskName ?? 'vision')}`,
    name: input.deskName ? `Desk: ${input.deskName}` : 'Desk Platformer',
    width,
    height,
    spawn,
    goal,
    platforms,
    hazards,
  };
}
