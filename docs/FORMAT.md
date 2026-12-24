# MCBP 图纸格式 v1

MC 建筑预览器只读取本格式。格式设计目标：**AI 容易生成、人容易检查、程序可以严格校验**。

## 1. 文件要求

| 项目 | 要求 |
| --- | --- |
| 扩展名 | 推荐 `.mcbp.json`（也接受 `.json` / `.mcbp`） |
| 编码 | UTF-8（可带 BOM），非 UTF-8 会被拒绝 |
| 大小 | ≤ 32 MB |
| 内容 | 标准 JSON（不允许注释、尾随逗号） |

## 2. 坐标系

与 Minecraft 一致：**X 向东（+）、Y 向上（+）、Z 向南（+）**。坐标 `(x, y, z)` 指一个方块格。
坐标可以为负，预览器会自动以建筑最小角为原点显示，但界面上显示的坐标始终是文件里的原始坐标。

## 3. 顶层字段

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `format` | ✅ | 固定为 `"mcbp"` |
| `version` | ✅ | 固定为 `1` |
| `name` / `description` / `author` | | 字符串 |
| `palette` | 使用 `layers` 时必填 | 单字符 → 方块 |
| `layers` | 三选一或组合 | 逐层字符画 |
| `fills` | 三选一或组合 | 长方体填充 |
| `blocks` | 三选一或组合 | 单个方块 |
| `parts` | | 命名的局部区域（卧室、某面墙…） |
| `meta` | | 自由附加信息，预览器忽略 |

未知字段会产生"提示"（可能是拼写错误），不会阻止加载。

## 4. 方块写法

```
minecraft:oak_planks
oak_planks                                    ← 省略命名空间 = minecraft
minecraft:oak_stairs[facing=north,half=bottom] ← 方块状态
```

- 必须全部小写；状态为 `key=value`，逗号分隔。
- `minecraft:air` 表示**清除**该位置已有方块。
- 也可写成对象：`{"block": "minecraft:oak_planks", "name": "橡木木板", "color": "#a2834f"}`
  - `name`：材料清单中的显示名（推荐 AI 填中文名）
  - `color`：覆盖预览颜色（自定义 / 模组方块时有用）

预览器对以下形状做了简化表现：台阶（`type`）、楼梯（`facing`/`half`）、门、活板门、梯子、告示牌、床、箱子、
地毯、压力板、铁轨、雪层、火把、灯笼、花草、花盆、按钮、栅栏 / 墙 / 玻璃板 / 铁栏杆（自动连接）、栅栏门等，
其余一律显示为完整方块。玻璃、冰、水为半透明。

## 5. palette 与 layers（推荐 AI 使用）

```json
"palette": { "P": "minecraft:oak_planks", "G": "minecraft:glass_pane" },
"layers": [
  ["PPP", "PPP"],        ← y = 0
  ["PGP", "P.P"]         ← y = 1
]
```

- `layers[y]` 是第 y 层（自下而上，从 0 开始）。
- `layers[y][z]` 是该层的第 z 行（从北到南）。
- 行内第 x 个字符对应 `(x, y, z)`（从西到东）。
- `.` 和空格表示**留空**：不放置、也不覆盖其它方式放置的方块。
- palette 键必须是**单个字符**，且不能是 `.` 或空格。
- 同一层的行长度应一致，否则给出提示（可能错位）。
- 出现未定义字符是**错误**。

## 6. fills

```json
"fills": [
  { "from": [0, 0, 0], "to": [8, 0, 6], "block": "minecraft:cobblestone" },
  { "from": [0, 1, 0], "to": [8, 4, 6], "block": "P", "hollow": true }
]
```

`from`/`to` 为包含两端的对角坐标；`block` 可以是方块 ID 或 palette 字符；`hollow: true` 只填外壳。

## 7. blocks

```json
"blocks": [
  { "pos": [2, 1, 3], "block": "minecraft:chest[facing=west]" },
  [3, 1, 3, "minecraft:crafting_table"]
]
```

## 8. 合成顺序

**fills → layers → blocks**，后写入的覆盖先写入的。

## 9. parts（局部预览）

```json
"parts": [
  { "id": "bedroom", "name": "卧室", "boxes": [{ "from": [4, 0, 0], "to": [8, 3, 6] }], "note": "床头朝北" },
  { "id": "south_wall", "name": "南墙", "boxes": [{ "from": [0, 1, 6], "to": [8, 3, 6] }] }
]
```

- `name` 与 `boxes` 必填；一个部分可由多个长方体组成。
- 选中部分后，只显示该区域内的方块（其余显示为虚影），逐层切片也限定在该区域内。
- `id` 用于文件自动刷新后保持选择；`color` 为列表中的标识色；`note` 为施工说明。

## 10. 限制

| 项目 | 上限 |
| --- | --- |
| 每个方向尺寸 | 256 格 |
| 非空气方块数 | 2,000,000 |
| 坐标绝对值 | 4096 |
| 方块种类（含状态） | 4000 |
| parts 数量 | 256 |

## 11. 校验规则

**错误（拒绝加载，列出全部错误及 JSON 路径）**：JSON 语法错误（含行列号）、缺少或错误的 `format`/`version`、
字段类型错误、方块 ID 格式错误、palette 未定义字符、坐标非整数或越界、超出上述限制、没有任何方块。

**提示（正常加载）**：未知字段、行长度不一致、无法识别的方块 ID（以近似颜色显示）、部分区域为空或超出范围。

错误面板的「复制」按钮会把全部信息复制为纯文本，可以直接粘贴给 AI 让它修正。
文件被修改并保存后，预览器会自动重新加载，并保持当前视角、切层与选中部分。

## 12. 给 AI 的提示词模板

```text
请按 "MCBP v1" 格式输出一个 Minecraft 建筑图纸，只输出 JSON，不要任何解释或注释。
规则：
1. 顶层必须有 "format": "mcbp" 和 "version": 1，并给出 "name"、"description"。
2. 坐标系：X 向东、Y 向上、Z 向南。
3. 主体用 "palette" + "layers" 描述：layers[y][z] 是一行字符串，第 x 个字符对应 (x,y,z)；
   y 从 0 开始自下而上，z 从北到南，x 从西到东；"." 表示留空。同一层每行长度必须相同。
4. palette 的键是单个字符，值写成 {"block": "minecraft:xxx[状态]", "name": "中文名"}。
   方块 ID 全小写；楼梯、门、床等需要写 facing/half/part 等状态。
5. 大面积相同方块可用 "fills"：{"from":[x,y,z],"to":[x,y,z],"block":"字符或ID","hollow":false}；
   零散方块用 "blocks"：[x,y,z,"字符或ID"]。写入顺序 fills → layers → blocks，后者覆盖前者。
6. 用 "parts" 标出主要局部（如各房间、每面墙、屋顶）：
   {"id":"bedroom","name":"卧室","boxes":[{"from":[x,y,z],"to":[x,y,z]}],"note":"施工要点"}。
7. 尺寸每个方向不超过 256 格。
建筑需求：<在这里描述>
```
