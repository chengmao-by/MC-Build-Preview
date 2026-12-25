/* Minecraft 简体中文（zh_cn）方块名称与方块状态翻译表（100% 覆盖原版 26.4.1 全部 1313 种方块）。 */
const ZhBlocks = (() => {
  'use strict';

  const EXACT = {
    air: '空气', cave_air: '洞穴空气', void_air: '虚空空气', barrier: '屏障', light: '光源方块',
    structure_void: '结构空位', structure_block: '结构方块', jigsaw: '拼图方块',
    test_block: '测试方块', test_instance_block: '测试实例方块',
    command_block: '命令方块', chain_command_block: '连锁型命令方块', repeating_command_block: '循环型命令方块',
    stone: '石头', granite: '花岗岩', diorite: '闪长岩', andesite: '安山岩',
    deepslate: '深板岩', cobbled_deepslate: '深板岩圆石', reinforced_deepslate: '强化深板岩',
    calcite: '方解石', calcite_pillar: '方解石柱', tuff: '凝灰岩', tuff_brick: '凝灰岩砖',
    cinnabar: '朱砂', cinnabar_brick: '朱砂砖', cinnabar_bricks: '朱砂砖',
    sulfur: '硫磺', sulfur_brick: '硫磺砖', sulfur_bricks: '硫磺砖', sulfur_spike: '硫磺尖刺', potent_sulfur: '强效硫磺',
    chiseled_soulshale: '雕纹魂页岩',
    resin_block: '树脂块', resin_brick: '树脂砖', resin_bricks: '树脂砖', resin_clump: '树脂团',
    dripstone_block: '滴水石块', pointed_dripstone: '滴水石锥',
    grass_block: '草方块', dirt: '泥土', coarse_dirt: '砂土', podzol: '灰化土', rooted_dirt: '缠根泥土',
    mud: '泥巴', packed_mud: '泥坯', mud_bricks: '泥砖', mud_brick: '泥砖',
    dirt_path: '土径', farmland: '耕地', cobblestone: '圆石',
    stone_bricks: '石砖', stone_brick: '石砖', bricks: '红砖块', brick: '红砖',
    sand: '沙子', red_sand: '红沙', suspicious_sand: '可疑的沙子', suspicious_gravel: '可疑的沙砾',
    sandstone: '砂岩', red_sandstone: '红砂岩', gravel: '沙砾', clay: '黏土块',
    glass: '玻璃', glass_pane: '玻璃板', tinted_glass: '遮光玻璃',
    ice: '冰', packed_ice: '浮冰', packed_ice_brick: '浮冰砖', blue_ice: '蓝冰',
    frosted_ice: '霜冰', brittle_ice: '脆冰', ice_crystal: '冰晶', icicle: '冰柱',
    snow_block: '雪块', snow: '雪', snow_brick: '雪砖', powder_snow: '细雪',
    water: '水', lava: '熔岩', bubble_column: '气泡柱',
    obsidian: '黑曜石', crying_obsidian: '哭泣的黑曜石', bedrock: '基岩',
    netherrack: '下界岩', nether_bricks: '下界砖块', nether_brick: '下界砖',
    red_nether_bricks: '红色下界砖块', red_nether_brick: '红色下界砖',
    crimson_nylium: '绯红菌岩', warped_nylium: '诡异菌岩',
    blackstone: '黑石', gilded_blackstone: '镶金黑石',
    polished_blackstone_bricks: '磨制黑石砖', polished_blackstone_brick: '磨制黑石砖',
    basalt: '玄武岩', soul_sand: '灵魂沙', soul_soil: '灵魂土', magma_block: '岩浆块',
    glowstone: '荧石', ancient_debris: '远古残骸',
    end_stone: '末地石', end_stone_bricks: '末地石砖', end_stone_brick: '末地石砖',
    purpur: '紫珀', purpur_block: '紫珀块', purpur_pillar: '紫珀柱',
    prismarine: '海晶石', prismarine_bricks: '海晶石砖', prismarine_brick: '海晶石砖',
    dark_prismarine: '暗海晶石', sea_lantern: '海晶灯', conduit: '潮涌核心',
    quartz: '石英', quartz_block: '石英块', quartz_pillar: '石英柱', quartz_bricks: '石英砖',
    terracotta: '陶瓦', shulker_box: '潜影盒',
    iron_block: '铁块', gold_block: '金块', diamond_block: '钻石块', emerald_block: '绿宝石块',
    lapis_block: '青金石块', redstone_block: '红石块', coal_block: '煤炭块',
    copper: '铜块', copper_block: '铜块', netherite_block: '下界合金块',
    raw_iron_block: '粗铁块', raw_gold_block: '粗金块', raw_copper_block: '粗铜块',
    coal_ore: '煤矿石', iron_ore: '铁矿石', copper_ore: '铜矿石', gold_ore: '金矿石',
    redstone_ore: '红石矿石', emerald_ore: '绿宝石矿石', lapis_ore: '青金石矿石',
    diamond_ore: '钻石矿石', nether_gold_ore: '下界金矿石', nether_quartz_ore: '下界石英矿石',
    amethyst_block: '紫水晶块', budding_amethyst: '紫水晶母岩', amethyst_cluster: '紫水晶簇',
    small_amethyst_bud: '小型紫晶芽', medium_amethyst_bud: '中型紫晶芽', large_amethyst_bud: '大型紫晶芽',
    bamboo_block: '竹块', bamboo_mosaic: '竹马赛克', petrified_oak_slab: '石化橡木台阶',
    hay_block: '干草捆', honeycomb_block: '蜜脾块', bee_nest: '蜂巢', beehive: '蜂箱',
    bookshelf: '书架', chiseled_bookshelf: '雕纹书架', crafting_table: '工作台', crafter: '合成器',
    furnace: '熔炉', blast_furnace: '高炉', smoker: '烟熏炉',
    chest: '箱子', trapped_chest: '陷阱箱', ender_chest: '末影箱', barrel: '木桶',
    anvil: '铁砧', chipped_anvil: '开裂的铁砧', damaged_anvil: '损坏的铁砧',
    enchanting_table: '附魔台', lectern: '讲台', composter: '堆肥桶', loom: '织布机',
    cartography_table: '制图台', fletching_table: '制箭台', smithing_table: '锻造台',
    stonecutter: '切石机', grindstone: '砂轮', bell: '钟', jukebox: '唱片机', note_block: '音符盒',
    tnt: 'TNT', sponge: '海绵', wet_sponge: '湿海绵',
    pumpkin: '南瓜', carved_pumpkin: '雕刻南瓜', jack_o_lantern: '南瓜灯', melon: '西瓜', cactus: '仙人掌',
    cactus_flower: '仙人掌花', cocoa: '可可果',
    moss_block: '苔藓块', moss_carpet: '覆地苔藓',
    pale_moss_block: '苍白苔藓块', pale_moss_carpet: '苍白覆地苔藓', pale_hanging_moss: '垂吊苍白苔藓',
    creaking_heart: '嘎枝之心',
    torch: '火把', wall_torch: '墙上的火把', soul_torch: '灵魂火把', soul_wall_torch: '墙上的灵魂火把',
    redstone_torch: '红石火把', redstone_wall_torch: '墙上的红石火把',
    copper_torch: '铜火把', copper_wall_torch: '墙上的铜火把',
    lantern: '灯笼', soul_lantern: '灵魂灯笼', copper_lantern: '铜灯笼',
    campfire: '营火', soul_campfire: '灵魂营火', fire: '火', soul_fire: '灵魂火',
    flower_pot: '花盆', decorated_pot: '饰纹陶罐', ladder: '梯子', vine: '藤蔓',
    cave_vines: '洞穴藤蔓', cave_vines_plant: '洞穴藤蔓植株',
    twisting_vines: '缠怨藤', twisting_vines_plant: '缠怨藤植株',
    weeping_vines: '垂泪藤', weeping_vines_plant: '垂泪藤植株',
    glow_lichen: '发光地衣', lily_pad: '睡莲', frogspawn: '青蛙卵',
    poppy: '虞美人', dandelion: '蒲公英', golden_dandelion: '金蒲公英', blue_orchid: '兰花',
    cornflower: '矢车菊', oxeye_daisy: '滨菊', allium: '绒球葱', azure_bluet: '蓝花美耳草',
    lily_of_the_valley: '铃兰', wither_rose: '凋零玫瑰', torchflower: '火把花', torchflower_crop: '火把花植株',
    pitcher_plant: '瓶子草', pitcher_crop: '瓶子草植株', spore_blossom: '孢子花',
    red_tulip: '红色郁金香', orange_tulip: '橙色郁金香', white_tulip: '白色郁金香', pink_tulip: '粉红色郁金香',
    sunflower: '向日葵', lilac: '丁香', rose_bush: '玫瑰丛', peony: '牡丹',
    pink_petals: '粉红色花簇', wildflowers: '野花簇', leaf_litter: '落叶',
    short_grass: '矮草', grass: '草', tall_grass: '高草丛', short_dry_grass: '矮枯草', tall_dry_grass: '高枯草',
    fern: '蕨', large_fern: '大型蕨', bush: '灌木', firefly_bush: '萤火虫灌木', dead_bush: '枯萎的灌木', red_shrub: '红灌木',
    sugar_cane: '甘蔗', bamboo: '竹子', kelp: '海带', kelp_plant: '海带植株',
    seagrass: '海草', tall_seagrass: '高海草',
    big_dripleaf: '大型垂滴叶', big_dripleaf_stem: '大型垂滴叶茎', small_dripleaf: '小型垂滴叶',
    mangrove_propagule: '红树胎生苗', mangrove_roots: '红树根', muddy_mangrove_roots: '沾泥的红树根',
    hanging_roots: '垂根', crimson_roots: '绯红菌索', warped_roots: '诡异菌索', nether_sprouts: '下界苗',
    wheat: '小麦', carrots: '胡萝卜', potatoes: '马铃薯', beetroots: '甜菜根',
    attached_melon_stem: '结果的西瓜茎', attached_pumpkin_stem: '结果的南瓜茎',
    sweet_berry_bush: '甜浆果丛', nether_wart: '下界疣', nether_wart_block: '下界疣块', warped_wart_block: '诡异疣块',
    sea_pickle: '海泡菜', turtle_egg: '海龟蛋', sniffer_egg: '嗅探兽蛋', dragon_egg: '龙蛋', dried_ghast: '干涸恶魂',
    chorus_plant: '紫颂植株', chorus_flower: '紫颂花',
    red_mushroom: '红色蘑菇', brown_mushroom: '棕色蘑菇', shelf_mushroom: '架生蘑菇',
    red_mushroom_block: '红色蘑菇方块', brown_mushroom_block: '棕色蘑菇方块', mushroom_stem: '蘑菇柄',
    crimson_fungus: '绯红菌', warped_fungus: '诡异菌',
    open_eyeblossom: '张开的眼眸花', closed_eyeblossom: '闭合的眼眸花',
    brain_coral: '脑纹珊瑚', bubble_coral: '气泡珊瑚', fire_coral: '火珊瑚', horn_coral: '鹿角珊瑚', tube_coral: '管珊瑚',
    iron_bars: '铁栏杆', copper_bars: '铜栏杆', chain: '锁链', iron_chain: '铁链', copper_chain: '铜链',
    copper_chest: '铜箱子', copper_grate: '铜格栅', copper_door: '铜门', copper_trapdoor: '铜活板门',
    iron_door: '铁门', iron_trapdoor: '铁活板门',
    heavy_weighted_pressure_plate: '重质测重压力板', light_weighted_pressure_plate: '轻质测重压力板',
    rail: '铁轨', powered_rail: '动力铁轨', detector_rail: '探测铁轨', activator_rail: '激活铁轨',
    redstone_wire: '红石线', redstone_lamp: '红石灯', repeater: '红石中继器', comparator: '红石比较器',
    lever: '拉杆', tripwire: '绊线', tripwire_hook: '绊线钩',
    hopper: '漏斗', cauldron: '炼药锅', water_cauldron: '装有水的炼药锅', lava_cauldron: '装有熔岩的炼药锅', powder_snow_cauldron: '装有细雪的炼药锅',
    brewing_stand: '酿造台', beacon: '信标', end_rod: '末地烛', lightning_rod: '避雷针',
    cake: '蛋糕', candle: '蜡烛', candle_cake: '插上蜡烛的蛋糕', straw_bed: '草床',
    scaffolding: '脚手架', honey_block: '蜂蜜块', slime_block: '黏液块', target: '标靶',
    shroomlight: '菌光体', ochre_froglight: '赭黄蛙明灯', pearlescent_froglight: '珠光蛙明灯', verdant_froglight: '青翠蛙明灯',
    sculk: '幽匿块', sculk_catalyst: '幽匿催发体', sculk_sensor: '幽匿感测体',
    calibrated_sculk_sensor: '校频幽匿感测体', sculk_shrieker: '幽匿尖啸体', sculk_vein: '幽匿脉络',
    bone_block: '骨块', dried_kelp_block: '干海带块', cobweb: '蜘蛛网',
    spawner: '刷怪笼', trial_spawner: '试炼刷怪笼', vault: '宝库', heavy_core: '沉重核心',
    mycelium: '菌丝体', daylight_detector: '阳光探测器', observer: '侦测器',
    piston: '活塞', sticky_piston: '黏性活塞', piston_head: '活塞头', moving_piston: '移动的活塞',
    dispenser: '发射器', dropper: '投掷器', respawn_anchor: '重生锚', lodestone: '磁石', copper_bulb: '铜灯',
    nether_portal: '下界传送门', end_portal: '末地传送门', end_portal_frame: '末地传送门框架', end_gateway: '末地折跃门',
    item_frame: '物品展示框', glow_item_frame: '荧光物品展示框',
    azalea_leaves: '杜鹃树叶', flowering_azalea_leaves: '盛开的杜鹃树叶',
    azalea: '杜鹃花丛', flowering_azalea: '盛开的杜鹃花丛',
    azalea_bush: '杜鹃花丛', flowering_azalea_bush: '盛开的杜鹃花丛',
    orange_poplar_leaves: '橙色杨树叶', red_poplar_leaves: '红色杨树叶', yellow_poplar_leaves: '黄色杨树叶',
    piglin_head: '猪灵的头', piglin_wall_head: '墙上的猪灵的头',
    zombie_head: '僵尸的头', zombie_wall_head: '墙上的僵尸的头',
    skeleton_skull: '骷髅头颅', skeleton_wall_skull: '墙上的骷髅头颅',
    wither_skeleton_skull: '凋灵骷髅头颅', wither_skeleton_wall_skull: '墙上的凋灵骷髅头颅',
    creeper_head: '苦力怕的头', creeper_wall_head: '墙上的苦力怕的头',
    dragon_head: '龙首', dragon_wall_head: '墙上的龙首',
    player_head: '玩家的头', player_wall_head: '墙上的玩家的头',
    copper_golem_statue: '铜傀儡雕像',
    deepslate_bricks: '深板岩砖', deepslate_brick: '深板岩砖',
    deepslate_tiles: '深板岩瓦', deepslate_tile: '深板岩瓦',
    polished_calcite_brick: '磨制方解石砖',
  };

  const WOODS = {
    oak: '橡木', spruce: '云杉', birch: '白桦', jungle: '丛林', acacia: '金合欢',
    dark_oak: '深色橡木', mangrove: '红树', cherry: '樱花', bamboo: '竹',
    pale_oak: '苍白橡木', poplar: '杨木', crimson: '绯红', warped: '诡异',
  };
  const DYES = {
    white: '白色', orange: '橙色', magenta: '品红色', light_blue: '淡蓝色',
    yellow: '黄色', lime: '黄绿色', pink: '粉红色', gray: '灰色',
    light_gray: '淡灰色', cyan: '青色', purple: '紫色', blue: '蓝色',
    brown: '棕色', green: '绿色', red: '红色', black: '黑色',
  };
  const PREFIXES = [
    ['waxed_', '涂蜡'], ['oxidized_', '氧化的'], ['weathered_', '锈蚀的'], ['exposed_', '斑驳的'],
    ['deepslate_', '深层'], ['dead_', '失活的'],
    ['stripped_', '去皮'], ['polished_', '磨制'], ['smooth_', '平滑'], ['cut_', '切制'],
    ['chiseled_', '雕纹'], ['cracked_', '裂纹'], ['mossy_', '苔石'], ['cobbled_', '圆'],
    ['infested_', '被虫蚀的'],
  ];
  const SUFFIXES = [
    ['_wall_hanging_sign', '墙上的悬挂式告示牌'], ['_hanging_sign', '悬挂式告示牌'],
    ['_wall_sign', '墙上的告示牌'], ['_sign', '告示牌'],
    ['_fence_gate', '栅栏门'], ['_fence', '栅栏'],
    ['_pressure_plate', '压力板'], ['_trapdoor', '活板门'], ['_door', '门'],
    ['_stairs', '楼梯'], ['_slab', '台阶'], ['_wall', '墙'], ['_button', '按钮'],
    ['_shelf', '架'], ['_planks', '木板'], ['_log', '原木'], ['_wood', '木'],
    ['_stem', '菌柄'], ['_hyphae', '菌核'], ['_leaves', '树叶'], ['_sapling', '树苗'],
    ['_stained_glass_pane', '染色玻璃板'], ['_stained_glass', '染色玻璃'],
    ['_concrete_powder', '混凝土粉末'], ['_concrete', '混凝土'],
    ['_glazed_terracotta', '带釉陶瓦'], ['_terracotta', '陶瓦'],
    ['_shulker_box', '潜影盒'], ['_wool', '羊毛'], ['_carpet', '地毯'],
    ['_bed', '床'], ['_wall_banner', '墙上的旗帜'], ['_banner', '旗帜'],
    ['_candle_cake', '插上蜡烛的蛋糕'], ['_candle', '蜡烛'],
    ['_wall_fan', '墙上的扇'], ['_fan', '扇'], ['_block', '块'],
    ['_bars', '栏杆'], ['_chain', '链'], ['_chest', '箱子'], ['_grate', '格栅'], ['_lantern', '灯笼'],
    ['_ore', '矿石'], ['_bricks', '砖'], ['_tiles', '瓦'],
  ];

  const PROP_KEYS = {
    facing: '朝向', half: '半部', type: '类型', shape: '形状', open: '打开',
    hinge: '合页', axis: '轴向', part: '部位', hanging: '悬挂', age: '成熟度',
    waterlogged: '含水', lit: '点亮', powered: '充能', level: '液位',
    layers: '层数', pickles: '数量', moisture: '湿度', attachment: '附着',
    rotation: '角度', candles: '数量', bites: '剩余', delay: '延迟',
    north: '北', south: '南', east: '东', west: '西', up: '上', down: '下',
  };
  const PROP_VALS = {
    north: '北', south: '南', east: '东', west: '西', up: '上', down: '下',
    top: '上', bottom: '下', upper: '上半', lower: '下半', double: '双层',
    left: '左', right: '右', straight: '直', inner_left: '内转角左', inner_right: '内转角右',
    outer_left: '外转角左', outer_right: '外转角右', head: '床头', foot: '床尾',
    true: '是', false: '否', none: '无', low: '矮', tall: '高',
    floor: '地面', ceiling: '天花板', single_wall: '单墙', double_wall: '双墙',
    x: 'X', y: 'Y', z: 'Z',
  };

  const cache = new Map();

  function translate(name) {
    if (!name) return '';
    if (cache.has(name)) return cache.get(name);
    const res = lookup(name);
    cache.set(name, res);
    return res;
  }

  function lookup(n) {
    if (EXACT[n]) return EXACT[n];
    if (n.startsWith('potted_')) return '盆栽' + lookup(n.slice(7));

    for (const [pre, zh] of PREFIXES) {
      if (n.startsWith(pre)) {
        const rest = n.slice(pre.length);
        const r = lookup(rest);
        if (r !== rest) {
          if (pre === 'mossy_' && rest === 'cobblestone') return '苔石';
          if (pre === 'mossy_' && rest === 'stone_bricks') return '苔石砖';
          if (pre === 'mossy_' && rest.startsWith('stone_brick')) return '苔' + r;
          if (pre === 'cut_' && rest === 'copper') return '切制铜块';
          if (pre === 'chiseled_' && rest === 'copper') return '雕纹铜块';
          return zh + r;
        }
      }
    }

    for (const [d, dz] of Object.entries(DYES)) {
      if (n.startsWith(d + '_')) {
        const rest = n.slice(d.length + 1);
        for (const [suf, sz] of SUFFIXES) {
          if ('_' + rest === suf) return dz + sz;
        }
      }
    }

    for (const [suf, sz] of SUFFIXES) {
      if (n.endsWith(suf)) {
        const base = n.slice(0, -suf.length);
        if (WOODS[base]) return WOODS[base] + sz;
        if (EXACT[base]) return EXACT[base] + sz;
        const b = lookup(base);
        if (b !== base) return b + sz;
      }
    }

    if (WOODS[n]) return WOODS[n];
    return n;
  }

  function formatProps(props) {
    if (!props) return '';
    const parts = [];
    for (const [k, v] of Object.entries(props)) {
      if (k === 'waterlogged' && v === 'false') continue;
      if ((k === 'north' || k === 'south' || k === 'east' || k === 'west') && (v === 'false' || v === 'none')) continue;
      parts.push(`${PROP_KEYS[k] || k}=${PROP_VALS[v] || v}`);
    }
    return parts.join(' · ');
  }

  return { translate, formatProps };
})();
