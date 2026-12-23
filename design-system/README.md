# Northern Pines design system

One set of rules for every public page. `tokens.css` holds the values, `components.css` the shared pieces, `css/site.css` the header, footer and layout, and `css/pages.css` the parts inner pages share. Change a value in `tokens.css` and every page follows.

## The idea

The brand's picture is the model house: one small house that comes apart to show everything we work on. It opens the home page, stands beside inner-page headings in different siding colors, and has its lights on behind the estimate form. The pictures are in `assets/house/`. Real job photos are the proof; the model is never passed off as one.

## Voice

- Write like the owner talking to a homeowner in the driveway. "We" is Northern Pines, "you" is the homeowner.
- Sentence case everywhere. No small capitals line above headings, no arrows on links.
- Buttons say what happens: "Get a free estimate", "Open the visualizer".
- No invented stats or reviews.

## Color

- Light is the default: `surface-100` (white) for the page, `surface-000` (sage) for heroes and alternate sections, `surface-200` for panels and forms.
- `data-theme="dark"` is for bands on ink green (`pine`) or the evening sky (`dusk`). A white form inside one goes back to `data-theme="light"`.
- Text is `ink`, secondary text `ink-muted`. Links and prices use `accent-text`.
- `accent` fills the main button: ink on light, oak on dark. One main button per view.
- Status colors always come with a word.

## Type

Host Grotesk for everything, 400 to 700, self-hosted. `type-1` page headings, `type-2` section headings, `type-3` item headings, all 600 weight with `tight` spacing. Body is 17px and form fields never go below 16px.

## Space and shape

- `gutter` is the page side margin and `section` the space above and below a section.
- Buttons and chips are pills. Forms and tool panels use `radius-lg`, inputs `radius-sm`. Photos have square corners.
- Lists are divided by a line on top, not boxed into cards.

## Motion

Only the house moves by itself, and only when scrolled. Everything else answers a click. `prefers-reduced-motion` is respected everywhere.

## Accessibility floor

WCAG 2.1 AA: text at 4.5:1 or better, a visible `focus-ring` on every control, 44px targets for buttons, a label on every field, and everything usable by keyboard.

## Older material

`components/`, the banners and fog photo in `images/`, and the Cinzel and Inter fonts belong to the previous design. No public page loads them.
