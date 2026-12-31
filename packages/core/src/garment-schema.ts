import {
  DEFAULT_BASE_YARN_SWATCHES,
  DEFAULT_GARMENT_GAUGE,
  normalizeGarmentLayout,
  upgradeLegacyGarmentLayoutInput,
} from './garment.ts';
import type { GarmentLayoutState } from './garment.ts';

export const GARMENT_LAYOUT_SCHEMA_VERSION = 2;

export interface SchemaValidationIssue {
  field: string;
  message: string;
  allowed?: unknown;
  hint?: string;
}

export type GarmentValidationResult =
  | { ok: true; state: GarmentLayoutState; warnings: string[] }
  | { ok: false; errors: SchemaValidationIssue[] };

const VALID_GARMENTS = ['beanie', 'sweater', 'mittens', 'free'] as const;
const VALID_YARN_STYLES = ['merino', 'chunky', 'mohair'] as const;
const VALID_ZONES = ['custom', 'center', 'yoke', 'hem', 'band', 'pocket'] as const;
const VALID_RIBS = ['1x1', '2x2', '3x2'] as const;
const VALID_CONSTRUCTIONS = ['drop', 'raglan', 'set-in', 'yoke'] as const;
const VALID_FRONT_STYLES = ['pullover', 'cardigan'] as const;
const VALID_NECKLINES = ['crew', 'v-neck'] as const;
const VALID_EDGE_FINISHES = ['ribbed', 'rolled'] as const;
const VALID_SLEEVE_STYLES = ['sleeves', 'sleeveless'] as const;
const VALID_PANELS = ['body', 'sleeves'] as const;
const HEX_RE = /^#[0-9a-f]{6}$/i;

/**
 * Published JSON Schema (OpenAPI 3.0 / JSON Schema Draft 2020-12 compatible)
 * describing `GarmentLayoutState` so agents and tools can construct and validate
 * garments without guessing opaque UI fields.
 */
export const GARMENT_LAYOUT_JSON_SCHEMA = {
  $id: 'https://stitchgrid.app/schemas/garment-layout.v2.json',
  title: 'GarmentLayoutState',
  description:
    'Validated StitchGrid Garment Studio layout state. All numeric stitch/row coordinates on motifs and stripes are 0-based from the top-left of the resolved garment grid.',
  type: 'object',
  required: ['garment', 'gauge', 'targetSize'],
  additionalProperties: false,
  properties: {
    garment: {
      type: 'string',
      enum: [...VALID_GARMENTS],
      default: 'beanie',
      description: 'Garment silhouette type.',
    },
    baseYarnHex: {
      type: 'string',
      pattern: '^#[0-9a-fA-F]{6}$',
      default: '#f1e7d6',
      description: 'Main background yarn hex color (#rrggbb).',
    },
    yarnStyle: {
      type: 'string',
      enum: [...VALID_YARN_STYLES],
      default: 'merino',
      description: 'Visual yarn texture style.',
    },
    gauge: {
      type: 'object',
      required: ['swatchWidthCm', 'swatchHeightCm', 'stitches', 'rows'],
      description: 'Measured swatch gauge used to convert cm target dimensions into stitches and rows.',
      properties: {
        swatchWidthCm: { type: 'number', exclusiveMinimum: 0, maximum: 1000, default: 10 },
        swatchHeightCm: { type: 'number', exclusiveMinimum: 0, maximum: 1000, default: 10 },
        stitches: { type: 'number', exclusiveMinimum: 0, maximum: 1000, default: 20 },
        rows: { type: 'number', exclusiveMinimum: 0, maximum: 1000, default: 26 },
        yarn: { type: 'string', maxLength: 60 },
      },
    },
    targetSize: {
      type: 'object',
      required: ['widthCm', 'heightCm'],
      description: 'Target finished garment dimensions in centimetres (circumference for beanie/mittens, flat front/back panel width for sweater).',
      properties: {
        widthCm: { type: 'number', minimum: 5, maximum: 200 },
        heightCm: { type: 'number', minimum: 5, maximum: 200 },
      },
    },
    gridOverrides: {
      type: 'object',
      description: 'Optional manual stitch/row count overrides (null = derived from targetSize and gauge).',
      properties: {
        cols: { type: ['integer', 'null'], minimum: 8, maximum: 300 },
        rows: { type: ['integer', 'null'], minimum: 8, maximum: 300 },
      },
    },
    rib: {
      type: 'object',
      description: 'Bottom ribbing brim/hem specification.',
      properties: {
        type: { type: 'string', enum: [...VALID_RIBS], default: '2x2' },
        rows: { type: 'integer', minimum: 0, maximum: 60, default: 10, description: 'Primary/bottom rib rows (or rolled bottom-edge depth when sweater.hemFinish is "rolled").' },
        cuffRows: { type: 'integer', minimum: 0, maximum: 60, default: 0, description: 'Sweater/cardigan cuff rows (or rolled cuff depth when sweater.cuffFinish is "rolled").' },
        neckRows: { type: 'integer', minimum: 0, maximum: 60, default: 0, description: 'Sweater/cardigan neckband rib rows.' },
      },
    },
    beanie: {
      type: 'object',
      description: 'Beanie crown decrease options.',
      properties: {
        crownWedges: { type: 'integer', minimum: 4, maximum: 16, default: 8 },
        showCrownZone: { type: 'boolean', default: true },
      },
    },
    sweater: {
      type: 'object',
      description:
        'Sweater shaping and style options. Shoulder construction, front style and neckline are orthogonal: e.g. construction "raglan" + frontStyle "cardigan" + neckline "v-neck" describes a V-neck raglan cardigan.',
      properties: {
        construction: { type: 'string', enum: [...VALID_CONSTRUCTIONS], default: 'drop' },
        frontStyle: {
          type: 'string',
          enum: [...VALID_FRONT_STYLES],
          default: 'pullover',
          description: 'Front closure: closed pullover or open button-front cardigan.',
        },
        neckline: {
          type: 'string',
          enum: [...VALID_NECKLINES],
          default: 'crew',
          description: 'Front neckline shape: crew or V-neck.',
        },
        hemFinish: {
          type: 'string',
          enum: [...VALID_EDGE_FINISHES],
          default: 'ribbed',
          description: 'Bottom edge finish: ribbed or rolled stockinette. Roll depth uses rib.rows.',
        },
        cuffFinish: {
          type: 'string',
          enum: [...VALID_EDGE_FINISHES],
          default: 'ribbed',
          description: 'Sleeve cuff finish: ribbed or rolled stockinette. Roll depth uses rib.cuffRows.',
        },
        showSeamGuides: { type: 'boolean', default: true },
        neckWidthRatio: { type: 'number', minimum: 0.15, maximum: 0.6, default: 0.34 },
        armholeDropRatio: { type: 'number', minimum: 0.15, maximum: 0.55, default: 0.34 },
      },
    },
    sleeveStyle: {
      type: 'string',
      enum: [...VALID_SLEEVE_STYLES],
      default: 'sleeves',
      description: 'Sweater/cardigan sleeve option. "sleeveless" hides the sleeve canvas and omits sleeve instructions.',
    },
    sleeveSize: {
      type: 'object',
      description: 'Optional sweater/cardigan flat sleeve panel dimensions in cm. null derives from targetSize.',
      properties: {
        lengthCm: { type: ['number', 'null'], minimum: 5, maximum: 200, default: null },
        widthCm: { type: ['number', 'null'], minimum: 5, maximum: 200, default: null },
      },
    },
    measurements: {
      type: 'object',
      description: 'Optional sweater/cardigan fine measurements in cm. null derives auto defaults from body, gauge, rib and construction.',
      properties: {
        waistCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        bottomWidthCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        shoulderFullWidthCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        shoulderSeamCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        cuffWidthCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        cuffHeightCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        armholeCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        neckSizeCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        frontDropCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        backDropCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        shoulderDropCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        centerBackLengthCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
      },
    },
    cardiganButtons: {
      type: 'object',
      description: 'Optional cardigan button & placket settings in cm. null derives auto defaults.',
      properties: {
        buttonholeSizeCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        buttonGapCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        buttonStartCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        placketWidthCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
        placketLengthCm: { type: ['number', 'null'], minimum: 0, maximum: 200, default: null },
      },
    },
    partColors: {
      type: 'object',
      description: 'Separate trim/rib colors. Set any part to null to match base yarn.',
      properties: {
        hem: { type: ['string', 'null'], pattern: '^#[0-9a-fA-F]{6}$', default: null },
        cuff: { type: ['string', 'null'], pattern: '^#[0-9a-fA-F]{6}$', default: null },
        neck: { type: ['string', 'null'], pattern: '^#[0-9a-fA-F]{6}$', default: null },
      },
    },
    floatThreshold: {
      type: 'integer',
      minimum: 3,
      maximum: 15,
      default: 5,
      description: 'Warn when stranded colorwork floats exceed this many stitches.',
    },
    wrapX: {
      type: 'boolean',
      description: 'True for garments knitted in the round (beanie/mittens) so motifs wrap seamlessly across the seam.',
    },
    borShiftCols: {
      type: 'integer',
      minimum: -300,
      maximum: 300,
      default: 0,
      description: 'Non-destructive horizontal view shift for inspecting the Beginning of Round (BOR) seam.',
    },
    swatchWeightG: {
      type: ['number', 'null'],
      exclusiveMinimum: 0,
      maximum: 2000,
      default: null,
      description: 'Optional weight of the gauge swatch in grams for finished yarn weight estimation.',
    },
    baseYarnSwatches: {
      type: 'array',
      maxItems: 32,
      description: 'Optional customizable base yarn swatches shown in the studio.',
      items: {
        type: 'object',
        required: ['hex'],
        properties: {
          id: { type: 'string', maxLength: 48 },
          label: { type: 'string', maxLength: 32 },
          hex: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
        },
      },
    },
    stripes: {
      type: 'array',
      maxItems: 48,
      description: 'Background solid row fills / stripe bands painted underneath motifs (0-based inclusive row indexes).',
      items: {
        type: 'object',
        required: ['startRow', 'endRow', 'hex'],
        properties: {
          id: { type: 'string', maxLength: 64 },
          startRow: { type: 'integer', minimum: 0, maximum: 300 },
          endRow: { type: 'integer', minimum: 0, maximum: 300 },
          hex: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
          label: { type: 'string', maxLength: 40 },
        },
      },
    },
    motifs: {
      type: 'array',
      maxItems: 24,
      description: 'Placed motif charts rendered above the base yarn and stripes.',
      items: {
        type: 'object',
        required: ['sourceChartId'],
        properties: {
          id: { type: 'string', maxLength: 64 },
          sourceChartId: { type: 'string', maxLength: 128, description: 'ID of an existing StitchGrid chart.' },
          label: { type: 'string', maxLength: 80 },
          visible: { type: 'boolean', default: true },
          locked: { type: 'boolean', default: false },
          col: { type: 'integer', minimum: -500, maximum: 500, description: '0-based top-left column.' },
          row: { type: 'integer', minimum: -500, maximum: 500, description: '0-based top-left row.' },
          widthStitches: { type: 'integer', minimum: 1, maximum: 300 },
          heightRounds: { type: 'integer', minimum: 1, maximum: 300 },
          lockAspect: { type: 'boolean', default: true },
          repeatX: { type: 'integer', minimum: 1, maximum: 24, default: 1 },
          gapCols: { type: 'integer', minimum: 0, maximum: 100, default: 0 },
          presetZone: { type: 'string', enum: [...VALID_ZONES], default: 'custom' },
          flipX: { type: 'boolean', default: false },
          flipY: { type: 'boolean', default: false },
          colorMap: {
            type: 'object',
            description: 'Non-destructive per-motif color overrides: source lowercase #rrggbb -> target #rrggbb or "transparent".',
            additionalProperties: { type: 'string' },
          },
          panel: {
            type: 'string',
            enum: [...VALID_PANELS],
            default: 'body',
            description: 'Sweater/cardigan canvas panel this motif belongs to.',
          },
        },
      },
    },
    selectedMotifId: {
      type: ['string', 'null'],
      default: null,
    },
  },
} as const;

const GARMENT_LAYOUT_EXAMPLE_BASE = {
  beanie: {
    garment: 'beanie',
    baseYarnHex: '#f1e7d6',
    yarnStyle: 'merino',
    gauge: { ...DEFAULT_GARMENT_GAUGE },
    targetSize: { widthCm: 54, heightCm: 22 },
    gridOverrides: { cols: 108, rows: 57 },
    rib: { type: '2x2', rows: 10, cuffRows: 0, neckRows: 0 },
    beanie: { crownWedges: 8, showCrownZone: true },
    sweater: {
      construction: 'drop',
      frontStyle: 'pullover',
      neckline: 'crew',
      hemFinish: 'ribbed',
      cuffFinish: 'ribbed',
      showSeamGuides: true,
      neckWidthRatio: 0.34,
      armholeDropRatio: 0.34,
    },
    sleeveStyle: 'sleeves',
    sleeveSize: { lengthCm: null, widthCm: null },
    measurements: {
      waistCm: null,
      bottomWidthCm: null,
      shoulderFullWidthCm: null,
      shoulderSeamCm: null,
      cuffWidthCm: null,
      cuffHeightCm: null,
      armholeCm: null,
      neckSizeCm: null,
      frontDropCm: null,
      backDropCm: null,
      shoulderDropCm: null,
      centerBackLengthCm: null,
    },
    cardiganButtons: {
      buttonholeSizeCm: null,
      buttonGapCm: null,
      buttonStartCm: null,
      placketWidthCm: null,
      placketLengthCm: null,
    },
    partColors: { hem: null, cuff: null, neck: null },
    floatThreshold: 5,
    wrapX: true,
    borShiftCols: 0,
    swatchWeightG: 4.5,
    baseYarnSwatches: DEFAULT_BASE_YARN_SWATCHES.map((s) => ({ ...s })),
    stripes: [{ id: 'band-1', startRow: 38, endRow: 42, hex: '#28364b', label: 'Navy contrast band' }],
    motifs: [
      {
        id: 'motif-1',
        sourceChartId: 'abc12-def34',
        label: 'Nordic Star',
        visible: true,
        locked: false,
        col: 0,
        row: 22,
        widthStitches: 16,
        heightRounds: 14,
        lockAspect: true,
        repeatX: 6,
        gapCols: 2,
        presetZone: 'band',
        flipX: false,
        flipY: false,
        colorMap: {},
      },
    ],
    selectedMotifId: 'motif-1',
  },
  sweater: {
    garment: 'sweater',
    baseYarnHex: '#28364b',
    yarnStyle: 'merino',
    gauge: { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 22, rows: 28, yarn: 'DK wool' },
    targetSize: { widthCm: 52, heightCm: 62 },
    gridOverrides: { cols: null, rows: null },
    rib: { type: '1x1', rows: 12, cuffRows: 10, neckRows: 4 },
    beanie: { crownWedges: 8, showCrownZone: true },
    sweater: {
      construction: 'yoke',
      frontStyle: 'pullover',
      neckline: 'crew',
      hemFinish: 'ribbed',
      cuffFinish: 'ribbed',
      showSeamGuides: true,
      neckWidthRatio: 0.34,
      armholeDropRatio: 0.34,
    },
    sleeveStyle: 'sleeves',
    sleeveSize: { lengthCm: null, widthCm: null },
    measurements: {
      waistCm: null,
      bottomWidthCm: null,
      shoulderFullWidthCm: null,
      shoulderSeamCm: null,
      cuffWidthCm: null,
      cuffHeightCm: null,
      armholeCm: null,
      neckSizeCm: null,
      frontDropCm: null,
      backDropCm: null,
      shoulderDropCm: null,
      centerBackLengthCm: null,
    },
    cardiganButtons: {
      buttonholeSizeCm: null,
      buttonGapCm: null,
      buttonStartCm: null,
      placketWidthCm: null,
      placketLengthCm: null,
    },
    partColors: { hem: '#28364b', cuff: '#f1e7d6', neck: '#f1e7d6' },
    floatThreshold: 5,
    wrapX: false,
    borShiftCols: 0,
    swatchWeightG: 5,
    baseYarnSwatches: DEFAULT_BASE_YARN_SWATCHES.map((s) => ({ ...s })),
    stripes: [],
    motifs: [
      {
        id: 'yoke-1',
        sourceChartId: 'abc12-def34',
        label: 'Yoke motif',
        visible: true,
        locked: false,
        col: 0,
        row: 24,
        widthStitches: 16,
        heightRounds: 14,
        lockAspect: true,
        repeatX: 6,
        gapCols: 3,
        presetZone: 'yoke',
        flipX: false,
        flipY: false,
        colorMap: {},
      },
    ],
    selectedMotifId: 'yoke-1',
  },
  mittens: {
    garment: 'mittens',
    baseYarnHex: '#f2ece1',
    yarnStyle: 'chunky',
    gauge: { swatchWidthCm: 10, swatchHeightCm: 10, stitches: 24, rows: 30, yarn: 'Sport wool' },
    targetSize: { widthCm: 21, heightCm: 21 },
    gridOverrides: { cols: null, rows: null },
    rib: { type: '1x1', rows: 8, cuffRows: 8, neckRows: 0 },
    beanie: { crownWedges: 8, showCrownZone: true },
    sweater: {
      construction: 'drop',
      frontStyle: 'pullover',
      neckline: 'crew',
      hemFinish: 'ribbed',
      cuffFinish: 'ribbed',
      showSeamGuides: true,
      neckWidthRatio: 0.34,
      armholeDropRatio: 0.34,
    },
    sleeveStyle: 'sleeves',
    sleeveSize: { lengthCm: null, widthCm: null },
    measurements: {
      waistCm: null,
      bottomWidthCm: null,
      shoulderFullWidthCm: null,
      shoulderSeamCm: null,
      cuffWidthCm: null,
      cuffHeightCm: null,
      armholeCm: null,
      neckSizeCm: null,
      frontDropCm: null,
      backDropCm: null,
      shoulderDropCm: null,
      centerBackLengthCm: null,
    },
    cardiganButtons: {
      buttonholeSizeCm: null,
      buttonGapCm: null,
      buttonStartCm: null,
      placketWidthCm: null,
      placketLengthCm: null,
    },
    partColors: { hem: null, cuff: null, neck: null },
    floatThreshold: 5,
    wrapX: true,
    borShiftCols: 0,
    swatchWeightG: 3.5,
    baseYarnSwatches: DEFAULT_BASE_YARN_SWATCHES.map((s) => ({ ...s })),
    stripes: [],
    motifs: [],
    selectedMotifId: null,
  },
} satisfies Record<'beanie' | 'sweater' | 'mittens', GarmentLayoutState>;

export const GARMENT_LAYOUT_EXAMPLES: Record<'beanie' | 'sweater' | 'cardigan' | 'mittens', GarmentLayoutState> = {
  ...GARMENT_LAYOUT_EXAMPLE_BASE,
  cardigan: {
    ...GARMENT_LAYOUT_EXAMPLE_BASE.sweater,
    sweater: {
      ...GARMENT_LAYOUT_EXAMPLE_BASE.sweater.sweater,
      construction: 'raglan',
      frontStyle: 'cardigan',
      neckline: 'v-neck',
    },
    wrapX: false,
    motifs: [],
    selectedMotifId: null,
  },
};

const KNOWN_TOP_KEYS = new Set([
  'garment',
  'baseYarnHex',
  'yarnStyle',
  'gauge',
  'targetSize',
  'gridOverrides',
  'rib',
  'beanie',
  'sweater',
  'sleeveStyle',
  'sleeveSize',
  'measurements',
  'cardiganButtons',
  'partColors',
  'floatThreshold',
  'wrapX',
  'borShiftCols',
  'swatchWeightG',
  'baseYarnSwatches',
  'stripes',
  'motifs',
  'selectedMotifId',
]);

/**
 * Strictly validate a GarmentLayoutState payload and report machine-readable
 * `{ field, message, allowed?, hint? }` errors instead of silently coercing bad input.
 */
export function validateGarmentLayoutStrict(input: unknown): GarmentValidationResult {
  const errors: SchemaValidationIssue[] = [];
  const warnings: string[] = [];

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return {
      ok: false,
      errors: [
        {
          field: '$',
          message: 'Garment state must be a JSON object.',
          hint: 'Call GET /api/garments/schema to inspect required fields and examples.',
        },
      ],
    };
  }

  const raw = upgradeLegacyGarmentLayoutInput(input) as Record<string, unknown>;

  for (const key of Object.keys(raw)) {
    if (!KNOWN_TOP_KEYS.has(key)) {
      warnings.push(`Unknown field "${key}" will be ignored.`);
    }
  }

  if (raw.garment !== undefined && !(VALID_GARMENTS as readonly string[]).includes(String(raw.garment))) {
    errors.push({
      field: 'garment',
      message: `Invalid garment type "${String(raw.garment)}".`,
      allowed: [...VALID_GARMENTS],
      hint: 'Use one of: beanie, sweater, mittens, free. For a cardigan, set garment "sweater" with sweater.frontStyle "cardigan".',
    });
  }

  if (raw.baseYarnHex !== undefined && (typeof raw.baseYarnHex !== 'string' || !HEX_RE.test(raw.baseYarnHex.trim()))) {
    errors.push({
      field: 'baseYarnHex',
      message: `Invalid hex color "${String(raw.baseYarnHex)}".`,
      hint: 'Use a 6-digit hex color like "#f1e7d6".',
    });
  }

  if (raw.yarnStyle !== undefined && !(VALID_YARN_STYLES as readonly string[]).includes(String(raw.yarnStyle))) {
    errors.push({
      field: 'yarnStyle',
      message: `Invalid yarnStyle "${String(raw.yarnStyle)}".`,
      allowed: [...VALID_YARN_STYLES],
    });
  }

  if (raw.gauge !== undefined) {
    if (!raw.gauge || typeof raw.gauge !== 'object' || Array.isArray(raw.gauge)) {
      errors.push({
        field: 'gauge',
        message: 'gauge must be an object with swatchWidthCm, swatchHeightCm, stitches, and rows.',
      });
    } else {
      const g = raw.gauge as Record<string, unknown>;
      for (const k of ['swatchWidthCm', 'swatchHeightCm', 'stitches', 'rows'] as const) {
        if (g[k] !== undefined && (typeof g[k] !== 'number' || !Number.isFinite(g[k] as number) || (g[k] as number) <= 0)) {
          errors.push({
            field: `gauge.${k}`,
            message: `gauge.${k} must be a positive number.`,
          });
        }
      }
    }
  }

  if (raw.targetSize !== undefined) {
    if (!raw.targetSize || typeof raw.targetSize !== 'object' || Array.isArray(raw.targetSize)) {
      errors.push({ field: 'targetSize', message: 'targetSize must be an object { widthCm, heightCm }.' });
    } else {
      const ts = raw.targetSize as Record<string, unknown>;
      for (const k of ['widthCm', 'heightCm'] as const) {
        if (ts[k] !== undefined) {
          const n = ts[k];
          if (typeof n !== 'number' || !Number.isFinite(n) || n < 5 || n > 200) {
            errors.push({
              field: `targetSize.${k}`,
              message: `targetSize.${k} must be a number between 5 and 200 cm.`,
            });
          }
        }
      }
    }
  }

  if (raw.rib !== undefined) {
    if (!raw.rib || typeof raw.rib !== 'object' || Array.isArray(raw.rib)) {
      errors.push({ field: 'rib', message: 'rib must be an object { type, rows }.' });
    } else {
      const rib = raw.rib as Record<string, unknown>;
      if (rib.type !== undefined && !(VALID_RIBS as readonly string[]).includes(String(rib.type))) {
        errors.push({ field: 'rib.type', message: `Invalid rib type "${String(rib.type)}".`, allowed: [...VALID_RIBS] });
      }
      if (rib.rows !== undefined && (typeof rib.rows !== 'number' || !Number.isInteger(rib.rows) || rib.rows < 0 || rib.rows > 60)) {
        errors.push({ field: 'rib.rows', message: 'rib.rows must be an integer between 0 and 60.' });
      }
      for (const partKey of ['cuffRows', 'neckRows'] as const) {
        if (
          rib[partKey] !== undefined &&
          (typeof rib[partKey] !== 'number' || !Number.isInteger(rib[partKey]) || rib[partKey] < 0 || rib[partKey] > 60)
        ) {
          errors.push({ field: `rib.${partKey}`, message: `rib.${partKey} must be an integer between 0 and 60.` });
        }
      }
    }
  }

  if (raw.beanie !== undefined && raw.beanie && typeof raw.beanie === 'object' && !Array.isArray(raw.beanie)) {
    const b = raw.beanie as Record<string, unknown>;
    if (
      b.crownWedges !== undefined &&
      (typeof b.crownWedges !== 'number' || !Number.isInteger(b.crownWedges) || b.crownWedges < 4 || b.crownWedges > 16)
    ) {
      errors.push({ field: 'beanie.crownWedges', message: 'beanie.crownWedges must be an integer between 4 and 16.' });
    }
  }

  if (raw.sweater !== undefined && raw.sweater && typeof raw.sweater === 'object' && !Array.isArray(raw.sweater)) {
    const s = raw.sweater as Record<string, unknown>;
    if (s.construction !== undefined && !(VALID_CONSTRUCTIONS as readonly string[]).includes(String(s.construction))) {
      errors.push({
        field: 'sweater.construction',
        message: `Invalid sweater construction "${String(s.construction)}".`,
        allowed: [...VALID_CONSTRUCTIONS],
      });
    }
    if (s.frontStyle !== undefined && !(VALID_FRONT_STYLES as readonly string[]).includes(String(s.frontStyle))) {
      errors.push({
        field: 'sweater.frontStyle',
        message: `Invalid sweater front style "${String(s.frontStyle)}".`,
        allowed: [...VALID_FRONT_STYLES],
      });
    }
    if (s.neckline !== undefined && !(VALID_NECKLINES as readonly string[]).includes(String(s.neckline))) {
      errors.push({
        field: 'sweater.neckline',
        message: `Invalid sweater neckline "${String(s.neckline)}".`,
        allowed: [...VALID_NECKLINES],
      });
    }
    if (s.hemFinish !== undefined && !(VALID_EDGE_FINISHES as readonly string[]).includes(String(s.hemFinish))) {
      errors.push({
        field: 'sweater.hemFinish',
        message: `Invalid sweater hem finish "${String(s.hemFinish)}".`,
        allowed: [...VALID_EDGE_FINISHES],
      });
    }
    if (s.cuffFinish !== undefined && !(VALID_EDGE_FINISHES as readonly string[]).includes(String(s.cuffFinish))) {
      errors.push({
        field: 'sweater.cuffFinish',
        message: `Invalid sweater cuff finish "${String(s.cuffFinish)}".`,
        allowed: [...VALID_EDGE_FINISHES],
      });
    }
    if (
      s.neckWidthRatio !== undefined &&
      (typeof s.neckWidthRatio !== 'number' || !Number.isFinite(s.neckWidthRatio) || s.neckWidthRatio < 0.15 || s.neckWidthRatio > 0.6)
    ) {
      errors.push({ field: 'sweater.neckWidthRatio', message: 'sweater.neckWidthRatio must be between 0.15 and 0.6.' });
    }
    if (
      s.armholeDropRatio !== undefined &&
      (typeof s.armholeDropRatio !== 'number' || !Number.isFinite(s.armholeDropRatio) || s.armholeDropRatio < 0.15 || s.armholeDropRatio > 0.55)
    ) {
      errors.push({ field: 'sweater.armholeDropRatio', message: 'sweater.armholeDropRatio must be between 0.15 and 0.55.' });
    }
  }

  if (raw.sleeveStyle !== undefined && !(VALID_SLEEVE_STYLES as readonly string[]).includes(String(raw.sleeveStyle))) {
    errors.push({
      field: 'sleeveStyle',
      message: `Invalid sleeve style "${String(raw.sleeveStyle)}".`,
      allowed: [...VALID_SLEEVE_STYLES],
    });
  }

  if (raw.sleeveSize !== undefined) {
    if (!raw.sleeveSize || typeof raw.sleeveSize !== 'object' || Array.isArray(raw.sleeveSize)) {
      errors.push({ field: 'sleeveSize', message: 'sleeveSize must be an object { lengthCm, widthCm }.' });
    } else {
      const ss = raw.sleeveSize as Record<string, unknown>;
      for (const k of ['lengthCm', 'widthCm'] as const) {
        const v = ss[k];
        if (v === undefined || v === null) continue;
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 5 || v > 200) {
          errors.push({ field: `sleeveSize.${k}`, message: `sleeveSize.${k} must be null or a number between 5 and 200 cm.` });
        }
      }
    }
  }

  if (raw.measurements !== undefined) {
    if (!raw.measurements || typeof raw.measurements !== 'object' || Array.isArray(raw.measurements)) {
      errors.push({ field: 'measurements', message: 'measurements must be an object of cm values or null.' });
    } else {
      const m = raw.measurements as Record<string, unknown>;
      const keys = [
        'waistCm',
        'bottomWidthCm',
        'shoulderFullWidthCm',
        'shoulderSeamCm',
        'cuffWidthCm',
        'cuffHeightCm',
        'armholeCm',
        'neckSizeCm',
        'frontDropCm',
        'backDropCm',
        'shoulderDropCm',
        'centerBackLengthCm',
      ];
      for (const k of keys) {
        if (m[k] === undefined || m[k] === null) continue;
        if (typeof m[k] !== 'number' || !Number.isFinite(m[k] as number) || (m[k] as number) < 0 || (m[k] as number) > 200) {
          errors.push({ field: `measurements.${k}`, message: `measurements.${k} must be null or a number between 0 and 200 cm.` });
        }
      }
    }
  }

  if (raw.cardiganButtons !== undefined) {
    if (!raw.cardiganButtons || typeof raw.cardiganButtons !== 'object' || Array.isArray(raw.cardiganButtons)) {
      errors.push({ field: 'cardiganButtons', message: 'cardiganButtons must be an object of cm values or null.' });
    } else {
      const c = raw.cardiganButtons as Record<string, unknown>;
      const keys = ['buttonholeSizeCm', 'buttonGapCm', 'buttonStartCm', 'placketWidthCm', 'placketLengthCm'];
      for (const k of keys) {
        if (c[k] === undefined || c[k] === null) continue;
        if (typeof c[k] !== 'number' || !Number.isFinite(c[k] as number) || (c[k] as number) < 0 || (c[k] as number) > 200) {
          errors.push({ field: `cardiganButtons.${k}`, message: `cardiganButtons.${k} must be null or a number between 0 and 200 cm.` });
        }
      }
    }
  }

  if (raw.partColors !== undefined) {
    if (!raw.partColors || typeof raw.partColors !== 'object' || Array.isArray(raw.partColors)) {
      errors.push({ field: 'partColors', message: 'partColors must be an object { hem, cuff, neck }.' });
    } else {
      const pc = raw.partColors as Record<string, unknown>;
      for (const key of ['hem', 'cuff', 'neck'] as const) {
        const v = pc[key];
        if (v === undefined || v === null) continue;
        if (typeof v !== 'string' || !HEX_RE.test(v.trim())) {
          errors.push({ field: `partColors.${key}`, message: `partColors.${key} must be a 6-digit hex color or null.` });
        }
      }
    }
  }

  if (raw.floatThreshold !== undefined) {
    if (
      typeof raw.floatThreshold !== 'number' ||
      !Number.isInteger(raw.floatThreshold) ||
      raw.floatThreshold < 3 ||
      raw.floatThreshold > 15
    ) {
      errors.push({ field: 'floatThreshold', message: 'floatThreshold must be an integer between 3 and 15.' });
    }
  }

  if (raw.stripes !== undefined) {
    if (!Array.isArray(raw.stripes)) {
      errors.push({ field: 'stripes', message: 'stripes must be an array.' });
    } else if (raw.stripes.length > 48) {
      errors.push({ field: 'stripes', message: 'stripes can contain at most 48 bands.' });
    } else {
      raw.stripes.forEach((item, i) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors.push({ field: `stripes[${i}]`, message: 'Each stripe must be an object { startRow, endRow, hex, label? }.' });
          return;
        }
        const st = item as Record<string, unknown>;
        if (typeof st.hex !== 'string' || !HEX_RE.test(st.hex.trim())) {
          errors.push({ field: `stripes[${i}].hex`, message: 'Stripe hex must be a 6-digit hex color (#rrggbb).' });
        }
        if (typeof st.startRow !== 'number' || !Number.isInteger(st.startRow) || st.startRow < 0 || st.startRow > 300) {
          errors.push({ field: `stripes[${i}].startRow`, message: 'startRow must be an integer 0..300.' });
        }
        if (typeof st.endRow !== 'number' || !Number.isInteger(st.endRow) || st.endRow < 0 || st.endRow > 300) {
          errors.push({ field: `stripes[${i}].endRow`, message: 'endRow must be an integer 0..300.' });
        }
      });
    }
  }

  if (raw.motifs !== undefined) {
    if (!Array.isArray(raw.motifs)) {
      errors.push({ field: 'motifs', message: 'motifs must be an array.' });
    } else if (raw.motifs.length > 24) {
      errors.push({ field: 'motifs', message: 'motifs can contain at most 24 items.' });
    } else {
      raw.motifs.forEach((item, i) => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
          errors.push({ field: `motifs[${i}]`, message: 'Each motif must be an object with at least sourceChartId.' });
          return;
        }
        const m = item as Record<string, unknown>;
        if (typeof m.sourceChartId !== 'string' || !m.sourceChartId.trim()) {
          errors.push({
            field: `motifs[${i}].sourceChartId`,
            message: 'sourceChartId is required and must reference an existing chart id.',
          });
        }
        if (m.presetZone !== undefined && !(VALID_ZONES as readonly string[]).includes(String(m.presetZone))) {
          errors.push({
            field: `motifs[${i}].presetZone`,
            message: `Invalid presetZone "${String(m.presetZone)}".`,
            allowed: [...VALID_ZONES],
          });
        }
        if (m.repeatX !== undefined && (typeof m.repeatX !== 'number' || !Number.isInteger(m.repeatX) || m.repeatX < 1 || m.repeatX > 24)) {
          errors.push({ field: `motifs[${i}].repeatX`, message: 'repeatX must be an integer 1..24.' });
        }
        if (m.gapCols !== undefined && (typeof m.gapCols !== 'number' || !Number.isInteger(m.gapCols) || m.gapCols < 0 || m.gapCols > 100)) {
          errors.push({ field: `motifs[${i}].gapCols`, message: 'gapCols must be an integer 0..100.' });
        }
        if (m.panel !== undefined && !(VALID_PANELS as readonly string[]).includes(String(m.panel))) {
          errors.push({
            field: `motifs[${i}].panel`,
            message: `Invalid panel "${String(m.panel)}".`,
            allowed: [...VALID_PANELS],
          });
        }
        if (m.colorMap !== undefined && m.colorMap && typeof m.colorMap === 'object' && !Array.isArray(m.colorMap)) {
          for (const [k, v] of Object.entries(m.colorMap as Record<string, unknown>)) {
            if (!HEX_RE.test(k.trim())) {
              errors.push({
                field: `motifs[${i}].colorMap.${k}`,
                message: `colorMap key "${k}" must be a 6-digit hex color (#rrggbb).`,
              });
            }
            if (typeof v !== 'string' || (v.trim().toLowerCase() !== 'transparent' && !HEX_RE.test(v.trim()))) {
              errors.push({
                field: `motifs[${i}].colorMap.${k}`,
                message: `colorMap value "${String(v)}" must be #rrggbb or "transparent".`,
              });
            }
          }
        }
      });
    }
  }

  if (errors.length > 0) return { ok: false, errors };
  return { ok: true, state: normalizeGarmentLayout(raw), warnings };
}
