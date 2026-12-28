# Design

**Tuftle** is the name and the character, chosen on 27 December 2026: a small bird whose crest is a paintbrush. The paint changes colour with the state of the work.

The name was checked with web, npm and domain lookups. tuftle.app and the npm name showed no owner; tuftle.com is registered; Tufty, an assistant in Squirrel365, sounds similar. **No trademark check was made.** Do one before using the name in public.

## Where things are

| File | What it holds |
|---|---|
| `../prototype/web/src/mascots.ts` | The drawings: moods, helper colours, logos |
| `../prototype/web/src/theme.css` | Colours, title letters, corners and edges, light and dark |
| `../prototype/web/src/style.css` | Every part of the page |
| `../prototype/web/src/mood.ts` | Which mood is shown, from the real state of the work |
| `logos/` | Icon, one-colour mark and moods as SVG files |
| `contrast.mjs` | Checks text contrast |
| `other-options/` | Whorlie, Mothwick and Pebblet, no longer in the app |
| `previous-ui/` | The page as it was before the redesign |

## Rules

1. The mood is always true. It shows the state of the work and nothing else
2. On approvals the character is small and the facts are large. It never persuades
3. No state is shown by colour alone
4. Playful letters are for titles only
5. Motion stops with the computer's setting or the switch in Look
