# MY CASE Design Foundation

## Direction
Premium dark-first retail and admin experience using deep navy/near-black surfaces, warm gold as the primary action color, restrained status colors, and generous spacing. Light mode remains supported.

## Semantic tokens
- `background` / `foreground`: page canvas and readable text.
- `card` / `popover`: elevated surfaces.
- `primary`: gold primary actions with dark foreground for contrast.
- `accent`: secondary gold highlight; not a substitute for status colors.
- `muted`: quiet surfaces and supporting text.
- `sidebar`: deeper navy than the content canvas in dark mode.
- `chart-1..5`: distinct series colors, led by gold.

## Interaction and accessibility
- Keep focus rings visible through the semantic `ring` token.
- Preserve semantic destructive, success, warning, and informational colors.
- Respect `prefers-reduced-motion` (existing global rule).
- Keep both light and dark theme token sets; do not hard-code component colors when a semantic token exists.

## Scope of Phase 1
This change only establishes shared design tokens. It does not alter database schema, auth, product/order behavior, or production deployment.
