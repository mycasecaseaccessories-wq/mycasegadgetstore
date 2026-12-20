import { access, readFile } from "node:fs/promises";

const checks = [];
const fail = (message) => checks.push({ passed: false, message });
const pass = (message) => checks.push({ passed: true, message });

async function readRequired(path) {
  try {
    await access(new URL(`../${path}`, import.meta.url));
    return await readFile(new URL(`../${path}`, import.meta.url), "utf8");
  } catch {
    fail(`Required file exists: ${path}`);
    return "";
  }
}

const routePaths = [
  "src/routes/shop/index.tsx",
  "src/routes/shop/p.$id.tsx",
  "src/routes/shop/cart.tsx",
  "src/routes/shop/wishlist.tsx",
];

const routeSources = {};
for (const path of routePaths) {
  routeSources[path] = await readRequired(path);
  if (routeSources[path]) pass(`Storefront route present: ${path}`);
}

const css = await readRequired("src/styles.css");
const cart = routeSources["src/routes/shop/cart.tsx"];
const product = routeSources["src/routes/shop/p.$id.tsx"];
const storefront = routeSources["src/routes/shop/index.tsx"];

const required = [
  [css, ":focus-visible", "Keyboard-visible focus styles"],
  [css, "@media (max-width: 639px)", "Compact mobile layout breakpoint"],
  [css, "@media (min-width: 640px) and (max-width: 1023px)", "Tablet layout breakpoint"],
  [css, "prefers-reduced-motion: reduce", "Reduced-motion support"],
  [css, "@media (hover: none)", "Touch-device hover handling"],
  [cart, "aria-label={`Decrease quantity of ${i.name}`}", "Accessible cart decrease control"],
  [cart, "aria-label={`Increase quantity of ${i.name}`}", "Accessible cart increase control"],
  [cart, "aria-label={`Remove ${i.name}`}", "Accessible cart remove control"],
  [product, "isLoading: productLoading, isError: productError", "Product query loading and error state"],
  [product, 'role="alert"', "Product failure is announced to assistive technology"],
  [storefront, 'aria-label="Open menu"', "Mobile navigation has an accessible name"],
];

for (const [source, token, label] of required) {
  if (source.includes(token)) pass(label);
  else fail(label);
}

for (const check of checks) {
  console.log(`${check.passed ? "PASS" : "FAIL"} ${check.message}`);
}

const failures = checks.filter((check) => !check.passed).length;
if (failures) {
  console.error(`Release-readiness checks failed: ${failures}`);
  process.exitCode = 1;
} else {
  console.log(`All ${checks.length} MY CASE release-readiness checks passed.`);
}
