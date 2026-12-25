# MC 建筑预览器（McBuildPreview）

一款极简、轻量的 Windows 桌面端 Minecraft 3D 建筑预览工具，用于辅助玩家逐层建造，单文件 exe 约 **1.3 MB**，离线运行、零冗余依赖。

## 核心特性

- **原生支持 `.litematic` 与 `.schem` 投影**（同时兼容面向 AI 生成图纸的 `.mcbp.json` 格式）
- **应用内建筑库**：内置 `library/` 目录管理已有建筑，默认附带《中世纪田野小屋》与全量 1,305 种原版方块《全方块展示场》
- **XYZ 任意轴逐层显示 + 爆炸图**：支持「全部 / 累计 / 单层」切片、半透明虚影对照、层间距爆炸图预览
- **建造辅助工具**：右侧 100% 简体中文材料清单（支持搜索、**点击高亮同类方块**、一键导出 CSV）、**两点测距（`M`）**、**自由飞行模式（`F`：WASD + 空格/Shift）**
- **局部区域预览（Parts）**：支持按多区域（`.litematic` 的 `Regions` 或 `.mcbp.json` 的 `parts`）隔离查看某房间/某面墙
- **真实原版与外置材质包渲染**：完整解析 `blockstates`（含 `multipart` 与 `x/y` 旋转）与 `models`（精确 `elements`、子区域 UV 与元素旋转），支持原版 `.jar`、外置 `.zip` 与目录多包叠加
- **低开销轻量光影**：内置 WebGL2 轻量光影（烘焙体素 AO + 缓存太阳软阴影 + 冷暖天光 + ACES 色调映射），核显亦可流畅运行

## 快速开始

1. 前往 [Releases](../../releases) 下载最新版本的压缩包并解压。
2. 直接双击运行 `McBuildPreview.exe`（需要 Windows 10/11、.NET 9 Desktop Runtime 与系统自带 Edge WebView2）。
3. 详细操作指南请参阅 [使用说明书.md](使用说明书.md)，AI 图纸格式规范请参阅 [docs/FORMAT.md](docs/FORMAT.md)。

## 从源码构建

需要 `.NET 9 SDK`（Windows）：

```powershell
dotnet publish ".\src\McBuildPreview.csproj" -c Release -o ".\dist" --nologo
```

## 版权说明

本仓库**不包含** Mojang / Microsoft 版权所属的 Minecraft 原版贴图文件；请通过软件内置的「材质包 → 查找本机原版」从你本机已安装的正版 Minecraft 客户端加载，或导入你自己的外置材质包。
