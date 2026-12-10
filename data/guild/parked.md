# Parked Guild seeds

Ideas the player wants the Guild to take on later. Run one with the theme given, e.g.
`node tools/guild.mjs round --theme "<theme>"`. Move an item to "Run" once a round has used it.

## Fairgraves' Curse: find the missing partner (parked 2026-12-10)
Theme: `Fairgraves' Curse Spectral Fire: find the partner item, skill or mechanic that makes the stored-ignite explosion pay off`

- **The item:** Artillery Bow, grants Phantasmal Arrow. 1.0 (patch notes, 10/12/26 update): 200-300%
  increased Flammability Magnitude, 75-100% increased Ignite Magnitude. Attack Hits inflict Spectral Fire
  for 8 s, which is unchanged in 1.0.
- **Spectral Fire (poe2db):** ignite does no damage to the target; it feeds the fire instead. On expiry or
  death the fire explodes for everything absorbed, to all enemies within 1.8 m. Damage modifiers do not
  apply to the explosion.
- **The player's read:** they used it in early access (around 0.1) and later after its buff. It played
  like a strange herald that never got its partner item or skill to capitalise on it, or as if the
  wording was not quite right. Weak clear (ignite cannot kill, and an early kill releases little) and weak
  bossing (one burst per 8 s at most).
- **Brief for the builders:** do not just stack ignite. Find the partner: something that kills banked
  targets on cue, detonates or shortens the debuff, re-ignites from the explosion, or turns the
  pack-wide blast into the engine. Respect the player's build bar (on the move, at most 2 damage buttons).
- **Open tests (unconfirmed):** can the explosion ignite enemies, which could set off a chain through the
  pack? Does each hit refresh the 8 s timer, so a boss never pops? Do penetration and exposure apply to
  the explosion?
