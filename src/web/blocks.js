/* 方块外观表：颜色、透明度、简化形状。只做"指导建造"所需的近似表现，不依赖任何贴图资源。 */
const Blocks = (() => {
  'use strict';

  const RAW = 'stone 7e7e7e|granite 9a6b56|polished_granite 9c6a57|diorite bfbfc0|polished_diorite c1c1c3|andesite 888889|polished_andesite 848786|' +
    'deepslate 505053|cobbled_deepslate 4d4d50|polished_deepslate 48484a|deepslate_bricks 474747|deepslate_tiles 373737|calcite dfe0dc|tuff 6c6d66|' +
    'dripstone_block 866b5c|grass_block 7aa04a|dirt 866043|coarse_dirt 77553b|podzol 5b3f19|rooted_dirt 90684d|mud 3c393c|mud_bricks 8a6b50|' +
    'packed_mud 8e6b50|dirt_path 947a41|farmland 8f6644|cobblestone 7f7f7f|mossy_cobblestone 6e7a5d|stone_bricks 7a7a7a|mossy_stone_bricks 737a64|' +
    'cracked_stone_bricks 777675|chiseled_stone_bricks 777777|smooth_stone 9f9f9f|bricks 966253|sand dbcfa3|red_sand be6721|sandstone d8cb9b|' +
    'cut_sandstone d9cd9f|smooth_sandstone e0d6aa|chiseled_sandstone d8ca9b|red_sandstone b5621f|cut_red_sandstone bd6522|smooth_red_sandstone b5621f|' +
    'gravel 837f7e|clay a0a6b3|oak_planks a2834f|spruce_planks 735531|birch_planks c0af79|jungle_planks a07351|acacia_planks a85a32|' +
    'dark_oak_planks 432b14|mangrove_planks 763631|cherry_planks e3b3ad|bamboo_planks c2ad51|crimson_planks 653147|warped_planks 2b6963|' +
    'oak_log 6d5533|spruce_log 3b2610|birch_log d8d7d2|jungle_log 564419|acacia_log 676157|dark_oak_log 3c2e1a|mangrove_log 544229|cherry_log 371c29|' +
    'crimson_stem 5c1a1e|warped_stem 3a3a4d|stripped_oak_log b19159|stripped_spruce_log 755a35|stripped_birch_log c5b077|stripped_jungle_log ab8455|' +
    'stripped_acacia_log ae5c3b|stripped_dark_oak_log 60482d|stripped_mangrove_log 783630|stripped_cherry_log d79ca0|' +
    'oak_leaves 4a7a22|spruce_leaves 3a5e3a|birch_leaves 5f8a3f|jungle_leaves 4a8a1c|acacia_leaves 4d7a1e|dark_oak_leaves 3d6a18|' +
    'mangrove_leaves 4e7a24|cherry_leaves e8b4cf|azalea_leaves 5a7a2c|glass c8e1ec|tinted_glass 2c262f|ice 91b7fd|packed_ice 8db4fa|blue_ice 74a8fd|' +
    'snow_block f9fefe|snow f9fefe|water 3f76e4|lava d4580f|obsidian 0f0b19|crying_obsidian 200a3c|bedrock 555555|netherrack 612626|' +
    'nether_bricks 2c161a|red_nether_bricks 450709|blackstone 2a2328|polished_blackstone 35303b|polished_blackstone_bricks 302a31|basalt 505055|' +
    'polished_basalt 5c5c5e|smooth_basalt 48484e|soul_sand 513e32|glowstone ac8654|end_stone dbde9e|end_stone_bricks dae0a2|purpur_block a97da9|' +
    'purpur_pillar ab81ab|prismarine 63a29b|prismarine_bricks 63ac9e|dark_prismarine 335b4b|sea_lantern acc8be|quartz_block ebe5de|smooth_quartz ece6df|' +
    'quartz_pillar ebe6e0|chiseled_quartz_block e7e2da|quartz_bricks eae5dd|terracotta 985e43|iron_block dcdcdc|gold_block f6d03d|diamond_block 62ede4|' +
    'emerald_block 2acb57|lapis_block 1e43ab|redstone_block af1805|coal_block 101010|copper_block c06c50|cut_copper bf6b51|exposed_copper a17e68|' +
    'weathered_copper 6c9e6b|oxidized_copper 52a284|netherite_block 433e40|amethyst_block 8662bf|hay_block a68c0c|bookshelf 755f3c|' +
    'crafting_table 7a5c37|furnace 6e6e6e|blast_furnace 6c6c6c|smoker 6b5d4b|chest a2742c|trapped_chest a2742c|ender_chest 2e3b3d|barrel 85633a|' +
    'anvil 444444|enchanting_table 7d2a2a|lectern ad8a56|composter 7a5a32|loom 8e7a5d|cartography_table 685036|fletching_table b7a876|' +
    'smithing_table 3a3a46|stonecutter 7b7672|grindstone 8e8e8e|bell d9b13a|jukebox 5e3f2f|note_block 5d3c2c|tnt bd3c2a|sponge c4c04b|' +
    'pumpkin c67618|carved_pumpkin c67618|jack_o_lantern d79a2b|melon 6f9122|cactus 557d27|moss_block 596e2d|moss_carpet 596e2d|' +
    'torch ffd36b|wall_torch ffd36b|soul_torch 6ce5e8|soul_wall_torch 6ce5e8|redstone_torch c81e1e|lantern 6a5a48|soul_lantern 4f6a6e|' +
    'campfire 7a5a36|soul_campfire 4f6a6e|flower_pot 7a412f|ladder 7c6136|vine 3f6b1e|lily_pad 21802a|poppy c0261d|dandelion f0d92b|' +
    'cornflower 4669c4|oxeye_daisy d8dccc|allium a46bd0|azure_bluet c9d3d0|lily_of_the_valley e8e8e8|red_tulip c43a2a|orange_tulip e07a1f|' +
    'white_tulip e0e8e0|pink_tulip e8a8c8|short_grass 6a9a3b|grass 6a9a3b|tall_grass 6a9a3b|fern 5a8a3a|large_fern 5a8a3a|dead_bush 7d5b2a|' +
    'sugar_cane 92c25a|bamboo 5d8a1e|oak_sapling 4d7a22|spruce_sapling 3a5e3a|birch_sapling 6a9a3f|iron_bars 7a7c7a|chain 3a3e47|' +
    'iron_door c6c6c6|iron_trapdoor c6c6c6|rail 7b6a50|powered_rail 9a7a40|redstone_wire a60000|redstone_lamp 8f5a2f|lever 6d5a3c|hopper 3f3f42|' +
    'cauldron 3b3b3e|brewing_stand 7a6a48|beacon 76dfd7|end_rod e0dcd1|lightning_rod c06c50|cake e7cfaf|candle e4d6b0|scaffolding bb9459|' +
    'honey_block f6b72e|slime_block 70bf5b|target e2aa9e|shroomlight f19a4b|sculk 0d1e23|bone_block e1ddc9|dried_kelp_block 323b28|' +
    'mushroom_stem cbc4b9|red_mushroom_block c42f2c|brown_mushroom_block 957051|nether_wart_block 750a0a|warped_wart_block 177977|magma_block 8e3f1f|' +
    'cobweb e4e8ea|spawner 23323d|crimson_nylium 822222|warped_nylium 2b7265|mycelium 6f6266|daylight_detector 8a7a62|observer 646464|' +
    'piston 9a8a6a|sticky_piston 8a9a6a|dispenser 6e6e6e|dropper 6e6e6e|respawn_anchor 2a1a40|lodestone 8a8a8c|copper_bulb b8704a';

  const TABLE = new Map();
  for (const e of RAW.split('|')) { const [k, h] = e.split(' '); TABLE.set(k, hex(h)); }

  const DYES = ['light_blue', 'light_gray', 'magenta', 'orange', 'yellow', 'purple', 'white', 'brown', 'green', 'black', 'lime', 'pink', 'gray', 'cyan', 'blue', 'red'];
  const DYE_ORDER = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'];
  const dyeTable = s => { const a = s.split(' '); const m = {}; DYE_ORDER.forEach((d, i) => { m[d] = hex(a[i]); }); return m; };
  const WOOL = dyeTable('e9ecec f07613 bd44b3 3aafd9 f8c627 70b919 ed8dac 3e4447 8e8e86 158991 792aac 35399d 724728 546d1b a12722 141519');
  const CONC = dyeTable('cfd5d6 e06100 a9309f 2389c7 f1af15 5ea818 d5658e 373a3e 7d7d73 157788 64209c 2c2e8f 603b1f 495b24 8e2121 080a0f');
  const TERR = dyeTable('d1b2a1 a15325 95586c 716c89 ba8523 677534 a14e4e 392a23 876a61 575b5b 764656 4a3c5b 4d3323 4c532a 8f3d2e 251610');
  const DYE_RE = new RegExp('^(' + DYES.join('|') + ')_(.+)$');

  const KEYWORDS = [['glass', 'c8e1ec'], ['leaves', '4a7a22'], ['log', '6d5533'], ['wood', '6d5533'], ['planks', 'a2834f'], ['brick', '966253'],
    ['deepslate', '505053'], ['ore', '7e7e7e'], ['stone', '7e7e7e'], ['sand', 'dbcfa3'], ['copper', 'c06c50'], ['quartz', 'ebe5de'],
    ['concrete', '9a9a9a'], ['wool', 'e0e0e0'], ['ice', '91b7fd'], ['dirt', '866043'], ['iron', 'dcdcdc'], ['gold', 'f6d03d']];
  const SHAPE_SUFFIX = ['_stairs', '_slab', '_wall', '_fence_gate', '_fence', '_door', '_trapdoor', '_pressure_plate', '_button',
    '_wall_hanging_sign', '_hanging_sign', '_wall_sign', '_sign', '_pane'];

  function hex(h) { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  const mix = (c, t, k) => c.map((v, i) => Math.round(v + (t[i] - v) * k));

  function hashColor(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    const hue = ((h >>> 0) % 360) / 360, sat = 0.28, lit = 0.52;
    const f = n => { const k = (n + hue * 12) % 12; const a = sat * Math.min(lit, 1 - lit); return Math.round(255 * (lit - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4)];
  }

  /** 解析颜色：known=false 表示完全无法识别（会提示可能拼写错误）。 */
  function resolveColor(name) {
    if (TABLE.has(name)) return { rgb: TABLE.get(name), known: true };
    const dm = DYE_RE.exec(name);
    if (dm) {
      const d = dm[1], m = dm[2];
      if (/^(wool|carpet|bed|banner|wall_banner|candle)$/.test(m)) return { rgb: WOOL[d], known: true };
      if (m === 'concrete' || m === 'glazed_terracotta' || m === 'shulker_box') return { rgb: CONC[d], known: true };
      if (m === 'concrete_powder') return { rgb: mix(CONC[d], [255, 255, 255], 0.2), known: true };
      if (m === 'terracotta') return { rgb: TERR[d], known: true };
      if (m === 'stained_glass' || m === 'stained_glass_pane') return { rgb: mix(CONC[d], [255, 255, 255], 0.25), known: true };
    }
    if (name.startsWith('waxed_')) return resolveColor(name.slice(6));
    if (name.startsWith('potted_')) return { rgb: TABLE.get('flower_pot'), known: true };
    if (name.endsWith('_wood')) return resolveColor(name.slice(0, -5) + '_log');
    if (name.endsWith('_hyphae')) return resolveColor(name.slice(0, -7) + '_stem');
    for (const suf of SHAPE_SUFFIX) {
      if (!name.endsWith(suf)) continue;
      const base = name.slice(0, -suf.length);
      for (const c of [base, base + 's', base + '_planks', base + '_block', base + '_bricks']) if (TABLE.has(c)) return { rgb: TABLE.get(c), known: true };
    }
    for (const [k, h] of KEYWORDS) if (name.includes(k)) return { rgb: hex(h), known: true };
    return { rgb: hashColor(name), known: false };
  }

  function alphaOf(n) {
    if (n === 'glass' || n === 'glass_pane') return 0.38;
    if (n.endsWith('stained_glass') || n.endsWith('stained_glass_pane')) return 0.6;
    if (n === 'tinted_glass') return 0.85;
    if (n === 'water' || n === 'bubble_column') return 0.55;
    if (n === 'ice') return 0.75;
    if (n === 'slime_block' || n === 'honey_block') return 0.8;
    return 1;
  }

  const B = (a, b, c, d, e, f) => [a / 16, b / 16, c / 16, d / 16, e / 16, f / 16];
  /** 贴墙薄板：位于 facing 的反方向一侧（门、梯子、墙上告示牌） */
  function panel(f, t) {
    t /= 16;
    switch (f) {
      case 'south': return [0, 0, 0, 1, 1, t];
      case 'west': return [1 - t, 0, 0, 1, 1, 1];
      case 'east': return [0, 0, 0, t, 1, 1];
      default: return [0, 0, 1 - t, 1, 1, 1];
    }
  }
  const PLANTS = /^(poppy|dandelion|blue_orchid|cornflower|oxeye_daisy|allium|azure_bluet|lily_of_the_valley|wither_rose|torchflower|pitcher_plant|pitcher_crop|open_eyeblossom|closed_eyeblossom|.+_tulip|short_grass|grass|tall_grass|short_dry_grass|tall_dry_grass|fern|large_fern|bush|firefly_bush|dead_bush|.+_sapling|sweet_berry_bush|red_mushroom|brown_mushroom|.+_fungus|.+_roots|wheat|carrots|potatoes|beetroots|nether_wart|melon_stem|pumpkin_stem|attached_melon_stem|attached_pumpkin_stem|sunflower|lilac|rose_bush|peony|sugar_cane|cobweb|seagrass|tall_seagrass|kelp|kelp_plant|cave_vines|cave_vines_plant|twisting_vines|twisting_vines_plant|weeping_vines|weeping_vines_plant|nether_sprouts|mangrove_propagule|big_dripleaf|big_dripleaf_stem|small_dripleaf|spore_blossom|pointed_dripstone|sulfur_spike|icicle|amethyst_cluster|.+_amethyst_bud|.+_coral|.+_coral_fan|.+_coral_wall_fan|fire|soul_fire|cactus_flower|golden_dandelion)$/;

  /** 旋转方向：dir 顺时针转 steps*90° */
  const DIRS = ['north', 'east', 'south', 'west'];
  function rotDir(f, steps) { const i = DIRS.indexOf(f); return i < 0 ? 'north' : DIRS[(i + steps + 4) % 4]; }

  /** 返回 null = 完整方块；数组 = 若干 [x0,y0,z0,x1,y1,z1]；{cross:true} = 交叉十字面；{connect:...} = 连接类 */
  function shapeOf(n, p) {
    if (n.endsWith('_slab')) return p.type === 'double' ? null : p.type === 'top' ? [B(0, 8, 0, 16, 16, 16)] : [B(0, 0, 0, 16, 8, 16)];
    if (n.endsWith('_stairs')) {
      const top = p.half === 'top', y0 = top ? 0 : 8, y1 = top ? 8 : 16;
      const base = top ? B(0, 8, 0, 16, 16, 16) : B(0, 0, 0, 16, 8, 16);
      const halfBox = d => ({ north: B(0, y0, 0, 16, y1, 8), south: B(0, y0, 8, 16, y1, 16), west: B(0, y0, 0, 8, y1, 16), east: B(8, y0, 0, 16, y1, 16) }[d] || B(0, y0, 0, 16, y1, 8));
      const f = p.facing || 'north', sh = p.shape || 'straight';
      if (sh === 'outer_left' || sh === 'outer_right') {
        const b1 = halfBox(f), b2 = halfBox(rotDir(f, sh === 'outer_right' ? 1 : -1));
        return [base, [Math.max(b1[0], b2[0]), y0 / 16, Math.max(b1[2], b2[2]), Math.min(b1[3], b2[3]), y1 / 16, Math.min(b1[5], b2[5])]];
      }
      if (sh === 'inner_left' || sh === 'inner_right') {
        return [base, halfBox(f), halfBox(rotDir(f, sh === 'inner_right' ? 1 : -1))];
      }
      return [base, halfBox(f)];
    }
    if (n.endsWith('_carpet') || n.endsWith('_pressure_plate') || n === 'rail' || n.endsWith('_rail') || n === 'redstone_wire' || n === 'lily_pad' || n === 'pink_petals' || n === 'wildflowers' || n === 'leaf_litter' || n === 'frogspawn') return [B(0, 0, 0, 16, 1, 16)];
    if (n === 'repeater' || n === 'comparator') return [B(0, 0, 0, 16, 2, 16)];
    if (n === 'tripwire') return [B(0, 1, 7, 16, 2, 9)];
    if (n === 'vine' || n === 'glow_lichen' || n === 'sculk_vein' || n === 'resin_clump') {
      const boxes = [];
      if (p.north === 'true') boxes.push(B(0, 0, 0, 16, 16, 1));
      if (p.south === 'true') boxes.push(B(0, 0, 15, 16, 16, 16));
      if (p.west === 'true') boxes.push(B(0, 0, 0, 1, 16, 16));
      if (p.east === 'true') boxes.push(B(15, 0, 0, 16, 16, 16));
      if (p.up === 'true') boxes.push(B(0, 15, 0, 16, 16, 16));
      if (p.down === 'true') boxes.push(B(0, 0, 0, 16, 1, 16));
      return boxes.length ? boxes : [B(0, 0, 15, 16, 16, 16)];
    }
    if (n === 'snow') { const l = Math.min(8, Math.max(1, parseInt(p.layers || '1', 10) || 1)); return l >= 8 ? null : [B(0, 0, 0, 16, l * 2, 16)]; }
    if (n === 'farmland' || n === 'dirt_path') return [B(0, 0, 0, 16, 15, 16)];
    if (n === 'cactus') return [B(1, 0, 1, 15, 16, 15)];
    if (n === 'end_portal_frame') return [B(0, 0, 0, 16, 13, 16)];
    if (n === 'sculk_sensor' || n === 'calibrated_sculk_sensor' || n === 'sculk_shrieker') return [B(0, 0, 0, 16, 8, 16)];
    if (n === 'nether_portal') return p.axis === 'z' ? [B(6, 0, 0, 10, 16, 16)] : [B(0, 0, 6, 16, 16, 10)];
    if (n.endsWith('_trapdoor')) return p.open === 'true' ? [panel(p.facing, 3)] : p.half === 'top' ? [B(0, 13, 0, 16, 16, 16)] : [B(0, 0, 0, 16, 3, 16)];
    if (n.endsWith('_door')) {
      const f = p.open === 'true' ? rotDir(p.facing || 'north', p.hinge === 'right' ? -1 : 1) : (p.facing || 'north');
      return [panel(f, 3)];
    }
    if (n === 'ladder') return [panel(p.facing, 1)];
    if (n.endsWith('_shelf')) return [panel(p.facing, 5)];
    if (n.endsWith('_wall_hanging_sign')) return [B(1, 0, 7, 15, 10, 9), B(0, 14, 6, 16, 16, 10)];
    if (n.endsWith('_hanging_sign')) return [B(1, 0, 7, 15, 10, 9)];
    if (n.endsWith('_wall_sign')) { const b = panel(p.facing, 1.5); b[1] = 4.5 / 16; b[4] = 12.5 / 16; return [b]; }
    if (n.endsWith('_sign')) return [B(0, 8, 7.2, 16, 16, 8.8), B(7, 0, 7, 9, 8, 9)];
    if (n.endsWith('_wall_banner')) {
      const b = panel(p.facing, 1.5);
      if (p.facing === 'east' || p.facing === 'west') { b[2] = 1 / 16; b[5] = 15 / 16; }
      else { b[0] = 1 / 16; b[3] = 15 / 16; }
      return [b];
    }
    if (n.endsWith('_banner')) return [B(7, 0, 7, 9, 16, 9), B(1, 1, 8.5, 15, 15, 9.8)];
    if (n.endsWith('_bed')) return [B(0, 0, 0, 16, 9, 16)];
    if (n === 'chest' || n === 'trapped_chest' || n === 'ender_chest') return [B(1, 0, 1, 15, 14, 15)];
    if (n === 'decorated_pot') return [B(1, 0, 1, 15, 14, 15), B(4, 14, 4, 12, 16, 12)];
    if (n === 'anvil' || n === 'chipped_anvil' || n === 'damaged_anvil') {
      return (p.facing === 'east' || p.facing === 'west')
        ? [B(2, 0, 2, 14, 4, 14), B(4, 4, 3, 12, 10, 13), B(3, 10, 0, 13, 16, 16)]
        : [B(2, 0, 2, 14, 4, 14), B(3, 4, 4, 13, 10, 12), B(0, 10, 3, 16, 16, 13)];
    }
    if (n === 'hopper') return [B(0, 10, 0, 16, 16, 16), B(4, 4, 4, 12, 10, 12), B(6, 0, 6, 10, 4, 10)];
    if (n === 'lectern') return [B(0, 0, 0, 16, 2, 16), B(4, 2, 4, 12, 14, 12), B(1, 12, 1, 15, 16, 15)];
    if (n === 'grindstone') return [B(4, 4, 2, 12, 16, 14), B(2, 0, 6, 14, 8, 10)];
    if (n === 'brewing_stand') return [B(1, 0, 1, 15, 2, 15), B(7, 2, 7, 9, 14, 9)];
    if (n === 'bell') return [B(4, 3, 4, 12, 13, 12)];
    if (n === 'lever' || n === 'tripwire_hook') return [B(5, 4, 5, 11, 10, 11)];
    if (n === 'sea_pickle' || n === 'turtle_egg') return [B(5, 0, 5, 11, 7, 11)];
    if (n === 'sniffer_egg' || n === 'dragon_egg') return [B(2, 0, 2, 14, 16, 14)];
    if (n === 'heavy_core') return [B(4, 0, 4, 12, 8, 12)];
    if (n === 'cocoa') return [B(4, 4, 4, 12, 12, 12)];
    if (n.endsWith('_head') || n.endsWith('_skull')) return [B(4, 0, 4, 12, 8, 12)];
    if (n.endsWith('wall_torch')) {
      const f = p.facing || 'north';
      const t = { north: B(7, 3, 12, 9, 13, 14), south: B(7, 3, 2, 9, 13, 4), west: B(12, 3, 7, 14, 13, 9), east: B(2, 3, 7, 4, 13, 9) }[f] || B(7, 3, 7, 9, 13, 9);
      return [t];
    }
    if (n === 'torch' || n.endsWith('_torch')) return [B(7, 0, 7, 9, 10, 9)];
    if (n === 'lantern' || n.endsWith('_lantern')) return p.hanging === 'true' ? [B(5, 1, 5, 11, 8, 11), B(7, 8, 7, 9, 16, 9)] : [B(5, 0, 5, 11, 7, 11)];
    if (n === 'end_rod' || n.endsWith('lightning_rod') || n === 'chain' || n.endsWith('_chain')) {
      if (p.axis === 'x' || p.facing === 'east' || p.facing === 'west') return [B(0, 7, 7, 16, 9, 9)];
      if (p.axis === 'z' || p.facing === 'north' || p.facing === 'south') return [B(7, 7, 0, 9, 9, 16)];
      return [B(7, 0, 7, 9, 16, 9)];
    }
    if (n === 'flower_pot' || n.startsWith('potted_')) return [B(5, 0, 5, 11, 6, 11)];
    if (n === 'bamboo') return [B(5, 0, 5, 11, 16, 11)];
    if (PLANTS.test(n)) return { cross: true };
    if (n.endsWith('_button')) {
      if (p.face === 'ceiling') return [B(5, 14, 6, 11, 16, 10)];
      if (p.face === 'wall') { const b = panel(p.facing, 2); b[1] = 6 / 16; b[4] = 10 / 16; return [b]; }
      return [B(5, 0, 6, 11, 2, 10)];
    }
    if (n === 'candle' || n.endsWith('_candle')) return [B(7, 0, 7, 9, 6, 9)];
    if (n === 'cake' || n.endsWith('_candle_cake')) return [B(1, 0, 1, 15, 8, 15)];
    if (n === 'campfire' || n === 'soul_campfire') return [B(0, 0, 0, 16, 7, 16)];
    if (n === 'enchanting_table') return [B(0, 0, 0, 16, 12, 16)];
    if (n === 'daylight_detector') return [B(0, 0, 0, 16, 6, 16)];
    if (n === 'stonecutter') return [B(0, 0, 0, 16, 9, 16)];
    if (n.endsWith('_fence_gate') && p.open === 'true') {
      const start = ['north', 'west'].includes(p.facing) ? 0 : 8;
      return ['east', 'west'].includes(p.facing)
        ? [B(start,5,0,start+8,16,2), B(start,5,14,start+8,16,16)]
        : [B(0,5,start,2,16,start+8), B(14,5,start,16,16,start+8)];
    }
    if (n.endsWith('_fence_gate')) return (p.facing === 'east' || p.facing === 'west') ? [B(7, 5, 0, 9, 16, 16)] : [B(0, 5, 7, 16, 16, 9)];
    if (n.endsWith('_fence')) return { connect: 'fence', post: B(6, 0, 6, 10, 16, 10), pmin: 6 / 16, pmax: 10 / 16, arms: [[7 / 16, 9 / 16, 6 / 16, 9 / 16], [7 / 16, 9 / 16, 12 / 16, 15 / 16]] };
    if (n.endsWith('_wall') && !n.includes('torch')) return { connect: 'wall', post: B(4, 0, 4, 12, 16, 12), pmin: 4 / 16, pmax: 12 / 16, arms: [[5 / 16, 11 / 16, 0, 14 / 16]], tallArms: [[5 / 16, 11 / 16, 0, 1]] };
    if (n.endsWith('_bars') || n.endsWith('glass_pane')) return { connect: 'pane', post: B(7, 0, 7, 9, 16, 9), pmin: 7 / 16, pmax: 9 / 16, arms: [[7 / 16, 9 / 16, 0, 1]] };
    return null;
  }

  /** p: loader 解析出的 {ns,name,id,props,propStr} */
  function makeType(p, colorHex, label) {
    const c = colorHex ? { rgb: hex(colorHex), known: true } : resolveColor(p.name);
    const shp = shapeOf(p.name, p.props);
    const zh = typeof ZhBlocks !== 'undefined' ? ZhBlocks.translate(p.name) : p.name;
    return {
      id: p.id, name: p.name, props: p.props,
      display: p.id + (p.propStr ? '[' + p.propStr + ']' : ''),
      label: label || zh || p.name,
      rgb: c.rgb, known: c.known, alpha: alphaOf(p.name),
      full: shp === null,
      cross: !!(shp && shp.cross),
      boxes: Array.isArray(shp) ? shp : null,
      connect: shp && shp.connect ? shp : null,
    };
  }

  function canToggle(t) {
    return t && /_(door|fence_gate|trapdoor)$/.test(t.name) && !/^iron_(door|trapdoor)$/.test(t.name);
  }

  function toggle(t) {
    const props = { ...t.props, open: t.props.open === 'true' ? 'false' : 'true' };
    const state = Object.keys(props).sort().map(k => k + '=' + props[k]).join(',');
    return { ...t, props, display: t.id + '[' + state + ']', boxes: shapeOf(t.name, props) };
  }

  return { makeType, canToggle, toggle };
})();
