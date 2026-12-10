# 1.0 gotchas for "Ignite Remnants Chayula"

Status lines filled from the 1.0 patch notes on 2026-12-08 (poe2db mirror of pathofexile2.com post 683;
rank: released patch notes). Gem and unique tooltips still need `diff` once poe2db flips to 1.0.
Re-read 2026-12-10 after the notes' "Updates for 10/12/26 (NZT)" block: no line touches Acolyte, Flame
Breath, ignite, remnants, Kalguuran gems, charms or Ward, so every Status below stands. Nearest miss:
Fairgraves' Curse (Artillery Bow) is now 200-300% Flammability / 75-100% Ignite Magnitude, but only while
the bow is the active weapon, so it does nothing for a talisman or staff build.
Originally unconfirmed as of 2026-12-06 (live 0.5.5e). Each would wreck or badly dent the build. Fill each
`Status` line when the 1.0 patch notes land (due a week before 11 December) and again once poe2db
flips to 1.0 (`node tools/poe2db.mjs status`). Confirm with the commands given, not memory.

Severity: **wreck** = engine gone, **dent** = a layer gone, **rough** = numbers worse.

---

## 1. Kalguuran gems do not go core (Runic Ward, Explosive Transmutation, Remnants of Kalguur, Repulsion, Verisium Manifestations, Scouring Flame) — **wreck**
- Why unconfirmed: they are 0.5 league content; nothing in the 1.0 material mentions them or Runic Ward.
- Confirm: `node tools/poe2db.mjs patch 1.0.0 --grep "Kalguur|Runic Ward|Verisium|Transmutation"`, then `diff "Explosive Transmutation"`, `diff "Remnants of Kalguur"`.
- Workaround: remnants still pay out buffs without explosions. Minions come from Living Lightning only (or Skyfall if that survives). Stuns stop mattering, so drop Blasphemy + Repulsion and free 60 Spirit. Brass Dome runeforging is moot; replace with a life or ES chest.
- Knock-on: lose the explosions and the 10 manifestations, so Withering Touch's home is gone (Wither only via Right Hand of Darkness or Living Lightning). Spirit frees up (ET 15, Kalguur 15, Manifestations 30, Blasphemy 60) to fund Siphon Elements + Mana Remnants + a second curse via Blasphemy if wanted.
- Status: **cleared** (1.0 patch notes, 2026-12-08). "Kalguuran Skill Changes" section: Remnants of Kalguur now 50% chance on *any* Immobilise (was stun only); Repulsion's Ward cost down ~66% but now charged per explosion (watch Ward drain at 10+ waves/s). ET, Manifestations, Scouring Flame unmentioned. The Brass Dome: new drops -10 to -5% max res; existing copies keep old values unless Divined, so don't Divine yours.

## 2. Flame Breath loses compounding ignites, or shapeshift/talismans become Druid-only — **wreck**
- Why unconfirmed: nothing in the 1.0 summary on Druid, Wyvern, talismans or ignite.
- Confirm: `diff "Flame Breath"`, `patch 1.0.0 --grep "Flame Breath|Shapeshift|Talisman|Compound"`.
- Workaround (compounding gone, breath still usable): the engine becomes ordinary ignite; keep Xoph's/Threads, stack ignite magnitude, add Elemental Weakness; damage drops hard on bosses, packs unchanged.
- Workaround (breath unusable on a Monk): Incinerate (channelled fire, ignites, takes Burgeon) or Flame Wall + a fire attack. Lose the pull-to-centre loop (Knockback + Empire's Grasp), the Power Charge empowerment, and the 800% tick rate that drives Fireflower and the manifestations.
- Knock-on: set two (Spiteful Floret + Shred) loses its purpose; Khatal's still useful on cooldowns.
- Status: **cleared and buffed** (patch notes). Flame Breath cooldown 6 s (was 10), movement penalty 30% (was 40%). Compounding and shapeshift class rules unmentioned. Bug fix: Flame Breath no longer scales with melee damage modifiers, so melee-damage nodes do nothing for it. Cooldowns now start when the effect begins.

## 3. Chaos stops feeding the ignite: Xoph's Pyre reworded by the support rework AND Threads of Chaos does not ship as leaked — **wreck**
- Why unconfirmed: the support rework is confirmed in outline only; Threads exists only in the annotated leak.
- Confirm: `diff "Xoph's Pyre"`, `diff "Acolyte of Chayula"`.
- Workaround: either one surviving is enough. If both fail, the ~180% Flame chaos only scales hits. Options: (a) accept hit-plus-ignite and add Elemental Penetration; (b) pivot to chaos hits with Withering Disintegration if Wither helps hits, giving up ignite entirely; (c) Blackflame Covenant only if the igniter becomes a fire spell (Incinerate).
- Knock-on: (b) ends Fireflower's role and the charm loop; (c) means option 2 of gotcha 2.
- Status: **cleared** (patch notes). The leaked "Threads of Chaos" ships as Unravelling: now requires Waking Dream, multi-choice with 4 options, one being "Your Chaos Damage also contributes to Flammability and Ignite Magnitudes". Xoph's Pyre unmentioned. With both, Xoph's clause is duplicated; check in PoB whether its other line still earns the socket.

## 4. Into the Breach / Choice of Power removed or reshaped on the new Acolyte tree — **dent**
- Why unconfirmed: the leak marks Waking Dream "unchanged?" and Choice of Power is on the annotated tree, but the tree layout is partial.
- Confirm: `diff "Acolyte of Chayula"`, `page "Into the Breach"`, `page "Flame of Chayula"`.
- Workaround: Mantra of Destruction grants purple Flames on empowered kills (needs a quarterstaff in set two, so swap Spiteful Floret for a staff and lose Rage). Siphon Elements for fire remnants. Without 50% increased remnant effect the Flame stack is ~12% a stack instead of ~17%.
- Knock-on: fewer remnants per second, so fewer explosions and Khatal's stacks; charm loop and Ward unaffected.
- Status: **silent, likely unchanged** (patch notes). Into the Breach, Waking Dream and Choice of Power not mentioned. Inner Turmoil removed (not in the plan). Chayula's Gift now also 20% of physical taken as chaos (confirmed). Keeper of the Flame and Shared Teachings confirmed new.

## 5. Fireflower's self-damage stops triggering charms — **dent**
- Why unconfirmed: it works today, but the 0.2.0e Thorns fix shows GGG treats it as a hit-status oddity.
- Confirm: `diff "Fireflower"`, `page "Ruby Charm"`, then test in game on day one.
- Workaround: Cast on Ignite as the trigger host for Elemental Weakness / Living Bomb (fires off the breath directly). Healing from Vigorous Remnants (3% life per remnant collected) plus Sap of Nightmares leech.
- Knock-on: Bijouborne loses its reason to exist; swap to a life/res belt. Charm effect nodes become free points.
- Status: **safe** (2026-12-10): it works in play today, and the patch notes do not mention Fireflower, Ruby Charm, Bijouborne or Cast on Charm Use, so it is unchanged in 1.0. Upside: charm slot cap is now 6 (was 3); belt implicits +1-2 (was +1-3); Rune of Liberation gives +1 charm slot in a weapon. Living Bomb's seed limit is now per enemy, which makes it a much better Cast on Charm Use pick.

## 6. Living Lightning bundles stop taking Culmination, or stop spending your Combo — **dent**
- How it works today: the bundles' melee attack takes Culmination II and spends Combo *you* built with
  Shred in set two (minions cannot hold Combo but can expend it); Ailith's Chimes turns that into your
  Power Charges.
- Why unconfirmed: confirmed they deal attack/spell damage matching the trigger. Bundles off Explosive
  Transmutation (a spell) would count as spell damage, and Culmination supports melee attacks only.
  Whether they remain minions is also unsaid.
- Confirm: `diff "Living Lightning II"`, `patch 1.0.0 --grep "Living Lightning|Combo"`.
- Workaround: host the tech in set two. Shred + Lightning Attunement + Living Lightning II +
  Culmination II + Ailith's Chimes: the swipes deal lightning, the bundles spawn attack-typed because an
  attack triggered them, Culmination attaches, Ailith's pays Power Charges. If the bundles still refuse
  Culmination, put Culmination II + Ailith's Chimes on Shred directly. Do not move any of it onto
  Flame Breath: no spare sockets, and the trio would displace Burgeon II, Momentum and Vorana's Siege.
- Knock-on: Flame Breath untouched, so the Scouring Flame-for-Ambrosia II swap stays available. Charges
  come from the set-two swap rather than passively from explosions: one slash per breath. Explosion-
  spawned bundles are gone, so minions fall to the 10-12 manifestations.
- Status: **hit** (patch notes). "Culmination I and II: Now Support Skills you use yourself", plus a bug fix: "Culmination could support the skills of minions despite stating that it could not". The bundles lose Culmination. Ailith's Chimes now grants one Power Charge per Combo expend (was 25% surpassing per Combo). Living Lightning confirmed to deal attack/spell damage matching the trigger. Corrected workaround: Culmination builds Combo only from your *other* melee strikes, so it cannot go on Shred if Shred is your only melee skill. Shred builds; a second Werewolf melee attack carries Culmination II + Ailith's Chimes. Tree max-charge sources are mostly removed, so fewer Power Charges to hold.

## 7. Wither becomes damage-over-time only by default — **rough**
- Why unconfirmed: inferred by Maxroll from the keystone text "Withered you inflict ALSO increases Chaos Hit Damage Taken".
- Confirm: `page "Withered"`, `page "Withering Touch"`.
- Workaround: swap Withering Touch on the manifestations for Rapid Attacks + Armour Break or an extra-chaos support. If Herald of the Dreamer's Decay is chaos DoT, keep Wither for it.
- Knock-on: lose up to 60% increased on the chaos portion of hits; ignite unaffected.
- Status: **flipped into a buff** (patch notes). "The Withered debuff now inflicts 5% increased Damage over time Taken, and can be inflicted up to 10 times." Ignite is damage over time, so the manifestations' Wither now feeds the ignite directly (up to 50% increased). Withering Touch also loses its 25% less damage. Never take Withering Disintegration (you deal no damage over time).

## 8. Hollow Mask loses "remnants affect allies" or the Remnant reservation efficiency — **rough / dent**
- Why unconfirmed: uniques are routinely rebalanced at launch.
- Confirm: `diff "The Hollow Mask"`.
- Workaround (ally sharing gone): minions get no chaos, so Withering Touch dies; use Right Hand of Darkness (minions 10% chance to Wither) or Bond of the Mamba style extra chaos.
- Workaround (efficiency gone): Remnant skills cost 30 each, so drop Mana Remnants and either Siphon Elements or the second curse. Spirit budget goes from ~135 to ~180.
- Status: **silent** (patch notes). Not mentioned; `diff "The Hollow Mask"` at launch.

## 9. Lineage supports rebalanced (Xoph's Pyre, Ailith's Chimes, Khatal's Rejuvenation, Vorana's Siege) — **rough**
- Why unconfirmed: the support rework is confirmed; its reach into lineage gems is not.
- Confirm: `diff` each name.
- Workaround: Khatal's -> tree cooldown recovery (Temporal Mastery, Limitless Pursuit). Ailith's -> Combat Frenzy-style charge generation on the tree or a charge-on-stun source via Repulsion stuns. Vorana's -> Magnified Area II.
- Knock-on: Flame Breath back to a 10 s cooldown without Khatal's; Power Charge uptime lower.
- Status: **partly** (patch notes). Ailith's Chimes reworked (see 6). Vorana's Siege 25% more vs isolated (was 20%). Xoph's Pyre and Khatal's Rejuvenation unmentioned. Flame Breath's base cooldown is 6 s now anyway.

## 10. Empire's Grasp or Knockback support changed — **rough**
- Why unconfirmed: unique rebalance risk; the pull is what keeps packs in the 2 m immolation.
- Confirm: `diff "Empire's Grasp"`, `page "Knockback"`.
- Workaround: drop Knockback from the breath and Repulsion's wave so nothing scatters. Use Vorana's Siege area and Magnified Area to cover a wider circle instead.
- Knock-on: re-ignite rate on stragglers falls; clear speed, not boss damage.
- Status: **cleared** (patch notes). Empire's Grasp loses 10-20% global physical and gains Sundered Armour on knockback against Fully Broken Armour; existing copies unchanged. Knockback reversal and the Knockback support unmentioned.

## 11. One-copy-per-support rule returns, or Remnant supports change — **rough**
- Why unconfirmed: the support rework description does not mention duplication.
- Confirm: `patch 1.0.0 --grep "Support Gem|duplicate|same Support"`, `diff "Harmonic Remnants II"`.
- Workaround: prioritise Abundant + Harmonic on Into the Breach (Flames) first, Remnants of Kalguur second, Mana Remnants last.
- Knock-on: Flame stacks fall from ~9.6 to ~6 steady state if the Flames lose both supports; Ward income drops a third.
- Status: **dent** (patch notes). Duplication unmentioned, but Harmonic Remnants II "no longer grants 20% chance for Supported Skills to create an additional Remnant" (pickup range 60% further instead). Remnant output drops from ~1.45x to 1.25x (Abundant alone), about 14% fewer remnants. Remnant Potency I is now 25% increased Remnant effect: on Into the Breach it likely beats Harmonic II (speculative, check in PoB).

## 12. Compounding ignite or Flammability rules change — **wreck if removed**
- Why unconfirmed: "Elemental Ailments" are listed among mechanics getting tree attention; no detail.
- Confirm: `patch 1.0.0 --grep "Ignite|Flammability|Compound"`, `page "Ignite"`.
- Workaround: as gotcha 2, option 1.
- Status: **cleared and buffed** (patch notes). Ignite base duration 5 s (was 4). Compounding unmentioned. Ignite I-III supports lose Flammability but gain faster ignite damage.

---

## How to fill this in
1. `node tools/poe2db.mjs status` until it reports 1.x live.
2. `node tools/poe2db.mjs diff "<Name>"` for every snapshot in `data/poe2db/pre/` (list below).
3. `node tools/poe2db.mjs patch 1.0.0 --grep "<terms above>"` for anything without a page.
4. Import the 1.0 tree: `.claude/skills/grok-tree` (`node tools/tree-ingest.mjs --list-pob`).
5. Update `data/analysis.json` `changes[]` and this file's Status lines; move settled items to the chart.

Snapshots held pre-1.0: Acolyte of Chayula, Flame Breath, Explosive Transmutation, Remnants of
Kalguur, Into the Breach, The Hollow Mask, The Brass Dome, Spiteful Floret, Ailith's Chimes, plus
the batch added with this file (Xoph's Pyre, Living Lightning II, Culmination II, Verisium
Manifestations, Repulsion, Withering Touch, Withered, Fireflower, Bijouborne, Empire's Grasp,
Wildwood's Gifts, Khatal's Rejuvenation, Cast on Charm Use, Harmonic Remnants II, Flame of Chayula).
