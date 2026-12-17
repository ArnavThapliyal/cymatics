// Style presets and validated overrides (spec §8).

export const PRESETS = Object.freeze({
  classic_sand: Object.freeze({
    name: 'Classic Sand',
    color: '#E8D9B0',
    grain: 0.70,
    thickness: 1.5,
    glow: 0,
  }),
  obsidian_ink: Object.freeze({
    name: 'Obsidian Ink',
    color: '#111111',
    grain: 0.00,
    thickness: 2.5,
    glow: 0,
  }),
  neon_resonance: Object.freeze({
    name: 'Neon Resonance',
    color: '#00F0FF',
    grain: 0.15,
    thickness: 2.0,
    glow: 6,
  }),
});

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

function validateColor(color) {
  if (typeof color !== 'string' || !HEX_COLOR_RE.test(color)) {
    throw new RangeError(`color must be #RRGGBB, got ${String(color)}`);
  }
  return color;
}

function validateRange(value, lo, hi, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < lo || value > hi) {
    throw new RangeError(`${name} must be in [${lo}, ${hi}], got ${String(value)}`);
  }
  return value;
}

export function getStyle(id = 'classic_sand', overrides = {}) {
  const base = PRESETS[id];
  if (!base) {
    throw new RangeError(`Unknown preset: ${String(id)}`);
  }
  const ov = overrides ?? {};
  return {
    color: ov.color == null ? base.color : validateColor(ov.color),
    grain: ov.grain == null ? base.grain : validateRange(ov.grain, 0, 1, 'grain'),
    thickness: ov.thickness == null ? base.thickness : validateRange(ov.thickness, 0.25, 20, 'thickness'),
    glow: ov.glow == null ? base.glow : validateRange(ov.glow, 0, 40, 'glow'),
  };
}
