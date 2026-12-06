# 1.0 gotchas for "Ignite Remnants Chayula"

Unconfirmed as of 2026-12-06 (live 0.5.5e). Each would wreck or badly dent the build. Fill each
`Status` line when the 1.0 patch notes land (due a week before 11 December) and again once poe2db
flips to 1.0 (`node tools/poe2db.mjs status`). Confirm with the commands given, not memory.

Severity: **wreck** = engine gone, **dent** = a layer gone, **rough** = numbers worse.

---

## 1. Kalguuran gems do not go core (Runic Ward, Explosive Transmutation, Remnants of Kalguur, Repulsion, Verisium Manifestations, Scouring Flame) — **wreck**
- Why unconfirmed: they are 0.5 league content; nothing in the 1.0 material mentions them or Runic Ward.
- Confirm: `node tools/poe2db.mjs patch 1.0.0 --grep "Kalguur|Runic Ward|Verisium|Transmutation"`, then `diff "Explosive Transmutation"`, `diff "Remnants of Kalguur"`.
- Workaround: remnants still pay out buffs without explosions. Minions come from Living Lightning only (or Skyfall if that survives). Stuns stop mattering, so drop Blasphemy + Repulsion and free 60 Spirit. Brass Dome runeforging is moot; replace with a life or ES chest.
- Knock-on: lose the explosions and the 10 manifestations, so Withering Touch's home is gone (Wither only via Right Hand of Darkness or Living Lightning). Spirit frees up (ET 15, Kalguur 15, Manifestations 30, Blasphemy 60) to fund Siphon Elements + Mana Remnants + a second curse via Blasphemy if wanted.
- Status: _unfilled_

## 2. Flame Breath loses compounding ignites, or shapeshift/talismans become Druid-only — **wreck**
- Why unconfirmed: nothing in the 1.0 summary on Druid, Wyvern, talismans or ignite.
- Confirm: `diff "Flame Breath"`, `patch 1.0.0 --grep "Flame Breath|Shapeshift|Talisman|Compound"`.
- Workaround (compounding gone, breath still usable): the engine becomes ordinary ignite; keep Xoph's/Threads, stack ignite magnitude, add Elemental Weakness; damage drops hard on bosses, packs unchanged.
- Workaround (breath unusable on a Monk): Incinerate (channelled fire, ignites, takes Burgeon) or Flame Wall + a fire attack. Lose the pull-to-centre loop (Knockback + Empire's Grasp), the Power Charge empowerment, and the 800% tick rate that drives Fireflower and the manifestations.
- Knock-on: set two (Spiteful Floret + Cross Slash) loses its purpose; Khatal's still useful on cooldowns.
- Status: _unfilled_

## 3. Chaos stops feeding the ignite: Xoph's Pyre reworded by the support rework AND Threads of Chaos does not ship as leaked — **wreck**
- Why unconfirmed: the support rework is confirmed in outline only; Threads exists only in the annotated leak.
- Confirm: `diff "Xoph's Pyre"`, `diff "Acolyte of Chayula"`.
- Workaround: either one surviving is enough. If both fail, the ~180% Flame chaos only scales hits. Options: (a) accept hit-plus-ignite and add Elemental Penetration; (b) pivot to chaos hits with Withering Disintegration if Wither helps hits, giving up ignite entirely; (c) Blackflame Covenant only if the igniter becomes a fire spell (Incinerate).
- Knock-on: (b) ends Fireflower's role and the charm loop; (c) means option 2 of gotcha 2.
- Status: _unfilled_

## 4. Into the Breach / Choice of Power removed or reshaped on the new Acolyte tree — **dent**
- Why unconfirmed: the leak marks Waking Dream "unchanged?" and Choice of Power is on the annotated tree, but the tree layout is partial.
- Confirm: `diff "Acolyte of Chayula"`, `page "Into the Breach"`, `page "Flame of Chayula"`.
- Workaround: Mantra of Destruction grants purple Flames on empowered kills (needs a quarterstaff in set two, so swap Spiteful Floret for a staff and lose Rage). Siphon Elements for fire remnants. Without 50% increased remnant effect the Flame stack is ~12% a stack instead of ~17%.
- Knock-on: fewer remnants per second, so fewer explosions and Khatal's stacks; charm loop and Ward unaffected.
- Status: _unfilled_

## 5. Fireflower's self-damage stops triggering charms — **dent**
- Why unconfirmed: it works today, but the 0.2.0e Thorns fix shows GGG treats it as a hit-status oddity.
- Confirm: `diff "Fireflower"`, `page "Ruby Charm"`, then test in game on day one.
- Workaround: Cast on Ignite as the trigger host for Elemental Weakness / Living Bomb (fires off the breath directly). Healing from Vigorous Remnants (3% life per remnant collected) plus Sap of Nightmares leech.
- Knock-on: Bijouborne loses its reason to exist; swap to a life/res belt. Charm effect nodes become free points.
- Status: _unfilled_

## 6. Living Lightning bundles stop taking Culmination, or stop spending your Combo — **dent**
- How it works today: the bundles' melee attack takes Culmination II and spends Combo *you* built with
  Cross Slash (minions cannot hold Combo but can expend it); Ailith's Chimes turns that into your Power
  Charges.
- Why unconfirmed: confirmed they deal attack/spell damage matching the trigger. Bundles off Explosive
  Transmutation (a spell) would count as spell damage, and Culmination supports melee attacks only.
  Whether they remain minions is also unsaid.
- Confirm: `diff "Living Lightning II"`, `patch 1.0.0 --grep "Living Lightning|Combo"`.
- Workaround: move Living Lightning II onto Flame Breath (an attack) so the bundles stay attack damage;
  empowered breath gains lightning to trigger it. If the pair still will not attach, put Culmination II +
  Ailith's Chimes on Cross Slash itself.
- Knock-on: on the breath the bundles scale with your attack damage and the Flame chaos. Explosions spawn
  nothing, so minions fall to the 10-12 manifestations and Hollow Mask sharing reaches only them.
- Status: _unfilled_

## 7. Wither becomes damage-over-time only by default — **rough**
- Why unconfirmed: inferred by Maxroll from the keystone text "Withered you inflict ALSO increases Chaos Hit Damage Taken".
- Confirm: `page "Withered"`, `page "Withering Touch"`.
- Workaround: swap Withering Touch on the manifestations for Rapid Attacks + Armour Break or an extra-chaos support. If Herald of the Dreamer's Decay is chaos DoT, keep Wither for it.
- Knock-on: lose up to 60% increased on the chaos portion of hits; ignite unaffected.
- Status: _unfilled_

## 8. Hollow Mask loses "remnants affect allies" or the Remnant reservation efficiency — **rough / dent**
- Why unconfirmed: uniques are routinely rebalanced at launch.
- Confirm: `diff "The Hollow Mask"`.
- Workaround (ally sharing gone): minions get no chaos, so Withering Touch dies; use Right Hand of Darkness (minions 10% chance to Wither) or Bond of the Mamba style extra chaos.
- Workaround (efficiency gone): Remnant skills cost 30 each, so drop Mana Remnants and either Siphon Elements or the second curse. Spirit budget goes from ~135 to ~180.
- Status: _unfilled_

## 9. Lineage supports rebalanced (Xoph's Pyre, Ailith's Chimes, Khatal's Rejuvenation, Vorana's Siege) — **rough**
- Why unconfirmed: the support rework is confirmed; its reach into lineage gems is not.
- Confirm: `diff` each name.
- Workaround: Khatal's -> tree cooldown recovery (Temporal Mastery, Limitless Pursuit). Ailith's -> Combat Frenzy-style charge generation on the tree or a charge-on-stun source via Repulsion stuns. Vorana's -> Magnified Area II.
- Knock-on: Flame Breath back to a 10 s cooldown without Khatal's; Power Charge uptime lower.
- Status: _unfilled_

## 10. Empire's Grasp or Knockback support changed — **rough**
- Why unconfirmed: unique rebalance risk; the pull is what keeps packs in the 2 m immolation.
- Confirm: `diff "Empire's Grasp"`, `page "Knockback"`.
- Workaround: drop Knockback from the breath and Repulsion's wave so nothing scatters. Use Vorana's Siege area and Magnified Area to cover a wider circle instead.
- Knock-on: re-ignite rate on stragglers falls; clear speed, not boss damage.
- Status: _unfilled_

## 11. One-copy-per-support rule returns, or Remnant supports change — **rough**
- Why unconfirmed: the support rework description does not mention duplication.
- Confirm: `patch 1.0.0 --grep "Support Gem|duplicate|same Support"`, `diff "Harmonic Remnants II"`.
- Workaround: prioritise Abundant + Harmonic on Into the Breach (Flames) first, Remnants of Kalguur second, Mana Remnants last.
- Knock-on: Flame stacks fall from ~9.6 to ~6 steady state if the Flames lose both supports; Ward income drops a third.
- Status: _unfilled_

## 12. Compounding ignite or Flammability rules change — **wreck if removed**
- Why unconfirmed: "Elemental Ailments" are listed among mechanics getting tree attention; no detail.
- Confirm: `patch 1.0.0 --grep "Ignite|Flammability|Compound"`, `page "Ignite"`.
- Workaround: as gotcha 2, option 1.
- Status: _unfilled_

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
