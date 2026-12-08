# MY CASE Design Foundation

## Brand direction
Use the original MY CASE purple-to-blue identity over deep navy/near-black surfaces. Purple is the primary action color; blue is the secondary accent. Keep light mode supported and use restrained semantic colors for success, warning, and destructive states.

## Semantic tokens
- `background` / `foreground`: page canvas and readable text.
- `card` / `popover`: elevated surfaces.
- `primary`: MY CASE purple primary actions.
- `accent`: brand blue for secondary highlights.
- `muted`: quiet surfaces and supporting text.
- `sidebar`: deeper navy than the content canvas in dark mode.
- `chart-1..5`: distinct series colors, led by purple and blue.
- `brand-gradient`: reusable purple-to-blue brand gradient.

## Interaction and accessibility
- Keep focus rings visible through the semantic `ring` token.
- Preserve semantic destructive, success, warning, and informational colors.
- Respect `prefers-reduced-motion` (existing global rule).
- Keep both light and dark theme token sets; prefer semantic tokens over hard-coded component colors.
- Maintain at least WCAG AA 4.5:1 contrast for normal text and primary actions.

## Scope of Phase 1
This change establishes shared brand and accessibility tokens. It does not alter database schema, auth, product/order behavior, or production deployment.
