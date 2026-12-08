import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");

function block(selector) {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`Missing ${selector} theme block`);
  const end = css.indexOf("\n}", start);
  if (end < 0) throw new Error(`Unclosed ${selector} theme block`);
  return css.slice(start, end);
}

function color(theme, name) {
  const match = theme.match(new RegExp(`--${name}:\\s*oklch\\(([^)]+)\\)`));
  if (!match) throw new Error(`Missing --${name} OKLCH token`);
  const values = match[1].trim().split(/[\s/]+/).slice(0, 3).map(Number);
  if (values.length !== 3 || values.some((value) => !Number.isFinite(value))) {
    throw new Error(`Invalid --${name} OKLCH token`);
  }
  return values;
}

function toSrgb([L, C, hue]) {
  const angle = (hue * Math.PI) / 180;
  const a = C * Math.cos(angle);
  const b = C * Math.sin(angle);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return linear.map((value) => {
    const channel = Math.max(0, Math.min(1, value));
    return channel <= 0.0031308
      ? 12.92 * channel
      : 1.055 * channel ** (1 / 2.4) - 0.055;
  });
}

function luminance(rgb) {
  const linear = rgb.map((value) =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  );
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(foreground, background) {
  const values = [luminance(toSrgb(foreground)), luminance(toSrgb(background))].sort(
    (a, b) => b - a,
  );
  return (values[0] + 0.05) / (values[1] + 0.05);
}

const themes = [
  { name: "light", tokens: block(":root") },
  { name: "dark", tokens: block(".dark") },
];

const checks = [
  ["body text", "foreground", "background", 4.5],
  ["primary button text", "primary-foreground", "primary", 4.5],
  ["accent text", "accent-foreground", "accent", 4.5],
  ["muted text", "muted-foreground", "background", 4.5],
  ["sidebar text", "sidebar-foreground", "sidebar", 4.5],
];

let failures = 0;
for (const theme of themes) {
  for (const [label, foreground, background, minimum] of checks) {
    const ratio = contrast(color(theme.tokens, foreground), color(theme.tokens, background));
    const passed = ratio >= minimum;
    console.log(`${passed ? "PASS" : "FAIL"} ${theme.name} ${label}: ${ratio.toFixed(2)}:1 (minimum ${minimum}:1)`);
    if (!passed) failures += 1;
  }
  const primaryHue = color(theme.tokens, "primary")[2];
  const isPurple = primaryHue >= 255 && primaryHue <= 300;
  console.log(`${isPurple ? "PASS" : "FAIL"} ${theme.name} primary hue is MY CASE purple: ${primaryHue}°`);
  if (!isPurple) failures += 1;

  const accentHue = color(theme.tokens, "accent")[2];
  const isBlue = accentHue >= 220 && accentHue <= 255;
  console.log(`${isBlue ? "PASS" : "FAIL"} ${theme.name} accent hue is MY CASE blue: ${accentHue}°`);
  if (!isBlue) failures += 1;
}

if (failures > 0) {
  console.error(`Design token checks failed: ${failures} issue(s)`);
  process.exitCode = 1;
} else {
  console.log("All MY CASE design token checks passed.");
}
