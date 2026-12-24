# Using the design system

- `README.md`: the rules. Read this first.
- `tokens.css`: every color, size, space and corner as a CSS variable, plus the font.
- `components.css`: shared classes (`np-btn`, `np-field`, `np-header`, `np-card`, `np-badge`).
- `tokens.json`: the colors as data, for design tools.

Load order on every page: `tokens.css`, `components.css`, `css/site.css`, `css/pages.css`, then the page's own CSS if it has any.
