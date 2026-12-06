# Licenses

Per-file asset records (source, license, link, note) are in **`assets-manifest.json`** — every file in `src/assets/` has one entry, and `tools/assets-manifest.test.ts` fails if one is missing.

## Assets (summary)

| Files | Source | License | Link |
|---|---|---|---|
| `pet-*`, `icon-coin/heart/paw/star/lock/clock`, `badge-lock`, `prop-comfort-toy` | Google Noto Emoji, 2D PNG (fallback art) | Images Apache-2.0 per repo README; repo root LICENSE file is OFL-1.1 (fonts). Copies: `licenses/noto-emoji-README.md`, `licenses/noto-emoji-LICENSE.txt` | https://github.com/googlefonts/noto-emoji |
| `owner-{a,b,c}-{calm,worried}` | Noto Emoji faces composited locally on avatar plates; worried adds a Kenney speech-drop | Apache-2.0 + CC0 | as above + https://kenney.nl/assets/emotes-pack |
| `emote-*` | Kenney Emotes Pack | CC0-1.0 (`licenses/kenney-CC0.txt`) | https://kenney.nl/assets/emotes-pack |
| `src/assets/audio/*.wav` | Kenney Interface Sounds (converted ogg→wav locally) | CC0-1.0 | https://kenney.nl/assets/interface-sounds |
| `bg-street-melbourne`, `plate-city-*`, `result-panel`, `overlay-room-closed`, `badge-clinic` | Local Style C colour placeholders (`bg-street-melbourne` Sage/Teal #45A999; `result-panel` Cream #F6EFDC; others still solid grey) | CC0 (project author) | — **placeholder: replace** with GPT art (same file name, size, anchor) |

## Final art, batch 1 (approved by the design director and Friday, 2026-12-06; files copied unchanged from the art team output folder)

| File | Source | License | Author | Link | Date checked |
|---|---|---|---|---|---|
| `src/assets/img/bg-clinic-melbourne.png` | chatmodel.ai · Nano Banana Pro (upstream: Google Gemini 3 Pro Image) · generated 2026-12-06 · local post: Real-ESRGAN ncnn CPU ×4, then placed into the 1640×2360 safe frame | Use rights as set out in the platform and upstream terms (see Link) | — | Session https://www.chatmodel.ai/image/0reNCNLXFe7lXD9v ; chatmodel terms https://www.chatmodel.ai/legal/terms-and-conditions (effective 2026-12-01, checked 2026-12-06); Google terms https://ai.google.dev/gemini-api/terms (effective 2026-03-23, checked 2026-12-06) | 2026-12-06 |
| `src/assets/img/title-owner-cat.png` | chatmodel.ai · Nano Banana Pro (upstream: Google Gemini 3 Pro Image) · generated and edited 2026-12-06 · local pocket repair, grey-key cutout, redrawn ground shadow, Real-ESRGAN ncnn CPU ×4 | Use rights as set out in the platform and upstream terms (see Link) | — | First draft https://www.chatmodel.ai/image/3p1i9YaJJaodFSBb ; edit https://www.chatmodel.ai/image/D0U7VEbebshDBb9V ; terms links as above | 2026-12-06 |
| `src/assets/img/title-owner-dog.png` | chatmodel.ai · Nano Banana Pro (upstream: Google Gemini 3 Pro Image) · generated 2026-12-06 (using #2 as Image 1) · local pocket repair, grey-key cutout, redrawn ground shadow, Real-ESRGAN ncnn CPU ×4, figure shifted down 24 px | Use rights as set out in the platform and upstream terms (see Link) | — | Session https://www.chatmodel.ai/image/4Nw6NMduJttbwirA ; terms links as above | 2026-12-06 |
| `src/assets/img/bg-world-map.png` | chatmodel.ai · Nano Banana Pro (upstream: Google Gemini 3 Pro Image) · generated and edited 2026-12-06 · Image 1 was a Natural Earth ne_50m_land (public domain) guide image · local removal of 1 px sea speckles, official map_16x9_to_3072x1536.sh (realesr-animevideov3-x3 + Lanczos), 4% sea-fog fade on the left and right | Use rights as set out in the platform and upstream terms (see Link); land shapes referenced Natural Earth, public domain | — | First draft https://www.chatmodel.ai/image/pWOvhgweq8CTtG9r ; edit https://www.chatmodel.ai/image/CyqVh9tntZggaNTE ; terms links as above | 2026-12-06 |

## Tutorial finger (Kenney, CC0)

| File | Source | License | Author | Link | Date checked |
|---|---|---|---|---|---|
| `src/assets/img/guide-finger.png` | Kenney Input Prompts 1.5a, file `Touch/Double/touch_finger_one.png`, locally recoloured (Cream fill #F6EFDC, Ink stroke #20223C, about 4 px on the 128 canvas). Official pack kept at `../vendor-assets/kenney_input-prompts_1.5.zip` (not shipped in the game). Pack licence file: `licenses/kenney-input-prompts-1.5a.txt`. | CC0 1.0 | Kenney | https://kenney.nl/assets/input-prompts ; licence https://creativecommons.org/publicdomain/zero/1.0/ | 2026-12-07 |

## Fonts

| Font | Package | License |
|---|---|---|
| Varela Round (headings) | `@fontsource/varela-round` (bundled locally, latin 400) | OFL-1.1 — `licenses/varela-round-OFL.txt` |
| Nunito Sans (body) | `@fontsource/nunito-sans` (bundled locally, latin 400/700) | OFL-1.1 — `licenses/nunito-sans-OFL.txt` |

## Rules

1. No asset may be added without an entry in `assets-manifest.json`.
2. Only CC0, CC-BY, Apache/MIT-like licenses, each with a proof link. CC-BY requires an in-game credit.
3. Paid assets need approval from the design director first, then Friday. Initial asset budget: US$50 total (nothing bought for this version).
4. AI-generated or locally generated assets: record the tool/script and date in the "source" / "note" fields.
5. The shipped version must not keep grey placeholders.

## Dependencies

| Package | License |
|---|---|
| Phaser | MIT |
| GSAP | GSAP Standard "No Charge" License — used only for modal pop-in/out and world-map drag inertia; re-check before a paid store release (https://gsap.com/licensing/) |
| Vite | MIT |
| vite-plugin-singlefile | MIT |
| TypeScript | Apache-2.0 |
| @fontsource/* | MIT (packages); fonts OFL-1.1 |
| Playwright (dev tool only, not shipped; symlinked from the local playwright-skill) | Apache-2.0 |
