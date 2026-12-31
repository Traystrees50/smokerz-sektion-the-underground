# Game polish backlog

Work in small batches on the `game-polish` branch. Keep the existing game
identity and saved progress compatible. Record completed work and remaining
issues here so the next session can pick up where it left off.

## Completed

- Restore object shadows when returning from low graphics quality.
- Measure actual frame time for automatic quality adjustment and ignore
  paused or hidden tabs.
- Fix the build script's file paths on Windows.
- Keep keyboard shortcuts out of text fields, clear held keys on focus loss,
  and fix chat submission and cancellation.
- Render chat messages as text and restore the crouch animation scale.
- Refresh game assets from the network when available, with a scoped offline
  cache and service worker registration that works under different base paths.
- Smooth player and NPC movement, animate their limbs, and add NPC portraits.
- Add rarity rings, active story markers, and a daily district survey with
  checkpoints and rewards.
- Add journal missions for surveys, warehouses, and the Supply Run. Save story
  progress locally so the story also works on the static host.
- Apply weekly event bonuses on the static host and fix repeated challenge
  payouts and daily resets.
- Improve time trial feedback and pause the journal while it is open.

## Next priorities

1. Play through the first minutes of a new game on desktop and mobile. Check
   movement, camera, tutorial prompts, and interaction feedback.
2. Review frame costs in crowded districts and reduce unnecessary work while
   preserving the appearance of nearby objects.
3. Review save and reconnect behavior when the backend is unavailable.
4. Improve visual and audio feedback for collecting, driving, and completing
   missions where playtesting shows a gap.

## Review process

Run the build and smoke checks after changes. Playtest visible changes when a
browser is available. Record what was checked and any limitations. Commit
completed batches locally for review before publishing.
