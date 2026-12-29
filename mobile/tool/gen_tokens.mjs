#!/usr/bin/env node
// Generates lib/src/theme/gc_colors.dart and gc_typography.dart from the
// GoCollab design-system tokens exported by the design canvas.
//
// Re-run after syncing design/gocollab.tokens.json:
//   node tool/gen_tokens.mjs
//
// Colours in the token file are a mix of hex and CSS oklch(). Flutter has no
// oklch, so we convert through Oklab -> linear sRGB -> gamma-encoded sRGB,
// which is the same path a browser takes. Out-of-gamut values are clipped per
// channel, matching how the web client renders them today.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');

const tokens = JSON.parse(
  readFileSync(resolve(root, 'design/gocollab.tokens.json'), 'utf8'),
);

/* ---------------------------------------------------------------- colour -- */

const clamp01 = (n) => (n < 0 ? 0 : n > 1 ? 1 : n);

/** Gamma-encode one linear-light sRGB channel. */
function encodeSrgb(c) {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.round(clamp01(v) * 255);
}

/** oklch(L C H) -> {r,g,b} 0-255. L is 0-1, C is absolute, H is degrees. */
function oklchToRgb(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const bb = C * Math.sin(h);

  // Oklab -> LMS (cube roots)
  const l_ = L + 0.3963377774 * a + 0.2158037573 * bb;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * bb;
  const s_ = L - 0.0894841775 * a - 1.291485548 * bb;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  // LMS -> linear sRGB
  return {
    r: encodeSrgb(+4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: encodeSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: encodeSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  };
}

const OKLCH = /^oklch\(\s*([\d.]+%?)\s+([\d.]+)\s+([\d.]+)\s*\)$/i;

/** Any supported CSS colour string -> 0xAARRGGBB literal text. */
function toArgb(value, resolveRef) {
  let v = String(value).trim();

  // `{token-name}` aliases, e.g. blush-700 -> {deep-pink}
  const alias = /^\{(.+)\}$/.exec(v);
  if (alias) return resolveRef(alias[1]);

  const ok = OKLCH.exec(v);
  if (ok) {
    let L = ok[1].endsWith('%') ? parseFloat(ok[1]) / 100 : parseFloat(ok[1]);
    const { r, g, b } = oklchToRgb(L, parseFloat(ok[2]), parseFloat(ok[3]));
    return argb(r, g, b);
  }

  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return argb(
      parseInt(h.slice(0, 2), 16),
      parseInt(h.slice(2, 4), 16),
      parseInt(h.slice(4, 6), 16),
    );
  }

  throw new Error(`Unsupported colour value: ${value}`);
}

const argb = (r, g, b) =>
  '0xFF' + [r, g, b].map((n) => n.toString(16).padStart(2, '0').toUpperCase()).join('');

/** kebab-case -> lowerCamelCase, with a leading `c` when it would start a digit. */
function dartName(name) {
  const camel = name.replace(/-([a-z0-9])/g, (_, c) => c.toUpperCase());
  return /^[0-9]/.test(camel) ? `c${camel}` : camel;
}

const byName = new Map(tokens.color.tokens.map((t) => [t.name, t]));

function resolveRef(name, seen = new Set()) {
  if (seen.has(name)) throw new Error(`Circular token alias at ${name}`);
  seen.add(name);
  const t = byName.get(name);
  if (!t) throw new Error(`Unknown token referenced: ${name}`);
  return toArgb(t.value.light, (n) => resolveRef(n, seen));
}

// Joined with a blank line below, and doc comments sit on their own line:
// that is what `dart format` produces, and CI checks the generated files are
// byte-identical to a formatted tree.
const colorLines = tokens.color.tokens.map((t) => {
  const literal = toArgb(t.value.light, (n) => resolveRef(n));
  const doc = (t.usage ?? '').replace(/\s+/g, ' ').trim();
  return `${doc ? `  /// ${doc}\n` : ''}  static const Color ${dartName(t.name)} = Color(${literal});`;
});

const banner = `// GENERATED FILE - DO NOT EDIT BY HAND.
//
// Source: design/gocollab.tokens.json (GoCollab design system v${tokens.version},
// synced from ${tokens.meta?.paths?.tokens?.[0] ?? 'the web client'} on ${tokens.meta?.synced ?? 'unknown date'}).
// Regenerate with: node tool/gen_tokens.mjs
`;

const colorsDart = `${banner}
import 'package:flutter/widgets.dart';

/// Every colour in the GoCollab design system, as a flat set of constants.
///
/// The system currently ships a single light theme; when a dark theme is added
/// to the token file this class gains a second set and [GcTheme] picks between
/// them. Prefer reading colours from \`Theme.of(context).colorScheme\` where one
/// exists -- reach in here for the brand-specific ones that Material has no
/// slot for (the \`gc*\` profile-page palette, the sticker tones, the ramps).
abstract final class GcColors {
${colorLines.join('\n\n')}
}
`;

/* ------------------------------------------------------------ typography -- */

const styles = tokens.type.groups.flatMap((g) =>
  g.styles.map((s) => ({ ...s, group: g.name })),
);

const px = (v) => parseFloat(String(v).replace('px', ''));

const typeLines = styles.map((s) => {
  const size = px(s.fontSize);
  const height = (px(s.lineHeight) / size).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
  const spacing = s.letterSpacing
    ? `\n    letterSpacing: ${(parseFloat(s.letterSpacing) * size).toFixed(3)},`
    : '';
  const doc = (s.usage ?? '').replace(/\s+/g, ' ').trim();
  return `${doc ? `  /// ${doc}\n` : ''}  static const TextStyle ${dartName(s.name)} = TextStyle(
    fontFamily: fontFamily,
    fontSize: ${size},
    height: ${height},
    fontWeight: FontWeight.w${s.fontWeight},${spacing}
  );`;
});

const typographyDart = `${banner}
import 'package:flutter/widgets.dart';

/// The GoCollab type scale.
///
/// \`letterSpacing\` is stored in the tokens as a CSS em value; Flutter wants
/// logical pixels, so each one is pre-multiplied by its own font size here.
abstract final class GcTypography {
  /// Satoshi ships with the web client. Until the .otf files are added to
  /// \`assets/fonts/\`, this resolves to the platform default and everything
  /// still lays out correctly -- only the letterforms differ.
  static const String fontFamily = '${tokens.type.fonts[0].family}';

${typeLines.join('\n\n')}
}
`;

const outDir = resolve(root, 'lib/src/theme');
mkdirSync(outDir, { recursive: true });
writeFileSync(resolve(outDir, 'gc_colors.dart'), colorsDart);
writeFileSync(resolve(outDir, 'gc_typography.dart'), typographyDart);

console.log(`gc_colors.dart      ${tokens.color.tokens.length} colours`);
console.log(`gc_typography.dart  ${styles.length} text styles`);
