# Animated icons and motion

The reader and admin applications use the official [UseAnimations React package](https://github.com/useAnimations/react-useanimations) (MIT license) for a small set of interactive icons. Its package license is distributed with the dependency. Only individual animation modules are imported; no remote icon assets are fetched at runtime.

## Inventory and mapping

| Area | Existing icon | Animated equivalent | Decision |
| --- | --- | --- | --- |
| Reader desktop and mobile navigation | Compass, Library, ScrollText | `explore`, `bookOpen`, `bookmark` | Brief interaction feedback; the active destination remains clear while still. |
| Reader navigation toggle | Menu | `menu` | The close symbol stays static to preserve clarity. |
| Reader session history | History | `clock` | Motion only on interaction. |
| Reader catalog | Search, SlidersHorizontal | `searchToX`, `filter` | Applied to the single search control and filter action, not every result. |
| Reader quest board | Gift | `gift` | Applied to the View Rewards action; the gallery remains view-only. |
| Admin navigation | BookOpen, Gift, Users, BarChart | `bookOpen`, `gift`, `users`, `barChart` | Restrained hover and focus feedback in navigation only. |
| Admin check-in, check-out, top-up, and card-link result | CheckCircle2 | `checkCircle` | Plays once only when a successful result is shown. |
| RFID, QR, seat map, quest swords, rank crest, status, book rows, inventory tables | Existing Lucide or custom icons | None | Kept static: official equivalents are not semantically close, or repeated animation would distract and cost rendering time. |

The reader registry lives in `apps/bonbon-ui-user/src/components/AnimatedIcon.tsx`. The admin registry lives in `apps/admin-dashboard/components/admin/AnimatedIcon.tsx`. Both keep their existing Lucide icon as a static fallback for reduced-motion users. Icons are decorative inside controls; the parent button retains the accessible name and original event handler.

## Motion rules

- No autoplay or looping on navigation and content icons. Their animation plays on user interaction.
- The icon does not own an action handler. Scanning, navigation, and database operations stay on their existing controls.
- Reader hover and press feedback uses roughly 200 ms transitions. Admin feedback is smaller and shorter.
- `prefers-reduced-motion: reduce` renders the static Lucide fallback and disables decorative CSS transitions.
- Repeated records, hundreds of book cards, and live status labels stay static for performance and clarity.
- Any future success, error, or loading animation must be driven by the real operation state and stop when that state ends.
