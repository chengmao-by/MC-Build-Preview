using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO.Compression;
using System.Text.Json;

namespace McBuildPreview;

/// <summary>
/// 资源包管理器：支持加载 Minecraft 原版 .jar、外置 .zip 材质包或解压后的文件夹，
/// 按优先级叠加解析 blockstates / models / textures，并将当前图纸用到的纹理打包成一张图集。
/// </summary>
internal sealed class PackManager : IDisposable
{
    public sealed record PackInfo(string Path, string Name, string Kind, bool Valid, string? Error);

    public sealed record BlockQuery(string Id, string Name, Dictionary<string, string> Props);

    public sealed record ResolvedAtlas(
        int AtlasWidth,
        int AtlasHeight,
        int TileSize,
        byte[] PngBytes,
        // 每个方块对应 6 个面 [+X, -X, +Y, -Y, +Z, -Z] 的图集坐标 [u0, v0, du, dv, tintR, tintG, tintB, alphaMode]
        // alphaMode: 0=不透明, 1=镂空(cutout), 2=半透明(blend)
        Dictionary<string, float[][]> Faces,
        int MatchedCount,
        int TotalCount);

    private sealed class PackSource : IDisposable
    {
        public string Path { get; }
        public string Name { get; }
        public string Kind { get; } // "jar" | "zip" | "dir"
        private readonly ZipArchive? _zip;
        private readonly Dictionary<string, ZipArchiveEntry>? _entries;

        public PackSource(string path)
        {
            Path = System.IO.Path.GetFullPath(path);
            Name = System.IO.Path.GetFileName(Path);
            if (Directory.Exists(Path))
            {
                Kind = "dir";
            }
            else if (File.Exists(Path))
            {
                Kind = Path.EndsWith(".jar", StringComparison.OrdinalIgnoreCase) ? "jar" : "zip";
                _zip = ZipFile.OpenRead(Path);
                _entries = new Dictionary<string, ZipArchiveEntry>(StringComparer.OrdinalIgnoreCase);
                foreach (var entry in _zip.Entries)
                {
                    if (string.IsNullOrEmpty(entry.Name)) continue;
                    string key = entry.FullName.Replace('\\', '/').TrimStart('/');
                    _entries[key] = entry;
                }
            }
            else
            {
                throw new FileNotFoundException("材质包不存在：" + path);
            }
        }

        public bool Exists(string relPath)
        {
            relPath = relPath.Replace('\\', '/').TrimStart('/');
            if (_entries != null) return _entries.ContainsKey(relPath);
            return File.Exists(System.IO.Path.Combine(Path, relPath.Replace('/', System.IO.Path.DirectorySeparatorChar)));
        }

        public Stream? Open(string relPath)
        {
            relPath = relPath.Replace('\\', '/').TrimStart('/');
            if (_entries != null)
            {
                return _entries.TryGetValue(relPath, out var entry) ? entry.Open() : null;
            }
            string full = System.IO.Path.Combine(Path, relPath.Replace('/', System.IO.Path.DirectorySeparatorChar));
            return File.Exists(full) ? File.OpenRead(full) : null;
        }

        public void Dispose() => _zip?.Dispose();
    }

    private readonly List<PackSource> _packs = new(); // 0 = 最高优先级（覆盖），末尾 = 基础包（如原版 jar）
    private readonly Dictionary<string, JsonDocument?> _jsonCache = new(StringComparer.OrdinalIgnoreCase);

    public IReadOnlyList<PackInfo> List() =>
        _packs.Select(p => new PackInfo(p.Path, p.Name, p.Kind, true, null)).ToList();

    public IReadOnlyList<string> GetPaths() => _packs.Select(p => p.Path).ToList();

    public void Clear()
    {
        foreach (var p in _packs) p.Dispose();
        _packs.Clear();
        ClearCache();
    }

    private void ClearCache()
    {
        foreach (var doc in _jsonCache.Values) doc?.Dispose();
        _jsonCache.Clear();
    }

    /// <summary>添加材质包：.jar 默认放到底部作为基础包，.zip / 文件夹默认放到顶部作为覆盖包。</summary>
    public PackInfo Add(string path, bool? asBase = null)
    {
        string full = Path.GetFullPath(path);
        int existing = _packs.FindIndex(p => string.Equals(p.Path, full, StringComparison.OrdinalIgnoreCase));
        if (existing >= 0)
        {
            var cur = _packs[existing];
            return new PackInfo(cur.Path, cur.Name, cur.Kind, true, null);
        }

        var src = new PackSource(full);
        bool putBottom = asBase ?? (src.Kind == "jar");
        if (putBottom) _packs.Add(src);
        else _packs.Insert(0, src);
        ClearCache();
        return new PackInfo(src.Path, src.Name, src.Kind, true, null);
    }

    public bool Remove(string path)
    {
        int i = _packs.FindIndex(p => string.Equals(p.Path, path, StringComparison.OrdinalIgnoreCase));
        if (i < 0) return false;
        _packs[i].Dispose();
        _packs.RemoveAt(i);
        ClearCache();
        return true;
    }

    public bool Move(string path, int delta)
    {
        int i = _packs.FindIndex(p => string.Equals(p.Path, path, StringComparison.OrdinalIgnoreCase));
        if (i < 0) return false;
        int j = Math.Clamp(i + delta, 0, _packs.Count - 1);
        if (i == j) return false;
        var item = _packs[i];
        _packs.RemoveAt(i);
        _packs.Insert(j, item);
        ClearCache();
        return true;
    }

    /// <summary>只读扫描常见本机 Minecraft 安装目录中的原版客户端 .jar。</summary>
    public static List<PackInfo> ScanLocalVanilla()
    {
        var found = new List<PackInfo>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var roots = new List<string>();

        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        if (!string.IsNullOrEmpty(appData))
            roots.Add(Path.Combine(appData, ".minecraft", "versions"));

        // 常见启动器便携目录（仅检查常见位置，不做全盘扫描）
        foreach (string drive in new[] { "C:", "D:", "E:" })
        {
            roots.Add(Path.Combine(drive + Path.DirectorySeparatorChar, ".minecraft", "versions"));
            roots.Add(Path.Combine(drive + Path.DirectorySeparatorChar, "Minecraft", ".minecraft", "versions"));
            roots.Add(Path.Combine(drive + Path.DirectorySeparatorChar, "Games", ".minecraft", "versions"));
        }

        foreach (string verRoot in roots)
        {
            if (!Directory.Exists(verRoot)) continue;
            try
            {
                foreach (string dir in Directory.EnumerateDirectories(verRoot))
                {
                    string verName = Path.GetFileName(dir);
                    string jar = Path.Combine(dir, verName + ".jar");
                    if (!File.Exists(jar) || !seen.Add(jar)) continue;
                    // 快速验证 jar 内确实包含原版方块贴图
                    try
                    {
                        using var zip = ZipFile.OpenRead(jar);
                        bool hasTex = zip.GetEntry("assets/minecraft/textures/block/stone.png") != null
                                   || zip.GetEntry("assets/minecraft/textures/blocks/stone.png") != null;
                        if (hasTex) found.Add(new PackInfo(jar, verName + ".jar", "jar", true, null));
                    }
                    catch { /* 忽略无法打开的 jar */ }
                }
            }
            catch { /* 忽略权限不足目录 */ }
        }

        found.Sort((a, b) => string.Compare(b.Name, a.Name, StringComparison.OrdinalIgnoreCase));
        return found;
    }

    // ---------- 资源读取 ----------
    private Stream? OpenAsset(string relPath)
    {
        foreach (var p in _packs)
        {
            var s = p.Open(relPath);
            if (s != null) return s;
        }
        return null;
    }

    private bool HasAsset(string relPath)
    {
        foreach (var p in _packs)
            if (p.Exists(relPath)) return true;
        return false;
    }

    private JsonDocument? ReadJson(string relPath)
    {
        if (_jsonCache.TryGetValue(relPath, out var cached)) return cached;
        using var s = OpenAsset(relPath);
        if (s == null) { _jsonCache[relPath] = null; return null; }
        try
        {
            var doc = JsonDocument.Parse(s);
            _jsonCache[relPath] = doc;
            return doc;
        }
        catch
        {
            _jsonCache[relPath] = null;
            return null;
        }
    }

    // ---------- 方块 → 6 面纹理映射 ----------
    // 面顺序与 viewer.js 一致：0=+X(east), 1=-X(west), 2=+Y(up), 3=-Y(down), 4=+Z(south), 5=-Z(north)
    private sealed record FaceTex(string Key, int[] Tint, int AlphaMode, string? OverlayKey = null, int[]? OverlayTint = null);

    public ResolvedAtlas? BuildAtlas(IReadOnlyList<BlockQuery> queries)
    {
        if (_packs.Count == 0 || queries.Count == 0) return null;

        // 1. 为每个方块解析 6 个面的纹理键
        var perBlock = new Dictionary<string, FaceTex?[]>(StringComparer.Ordinal);
        var uniqueTiles = new Dictionary<string, FaceTex>(StringComparer.Ordinal);
        int matched = 0;

        foreach (var q in queries)
        {
            string qKey = QueryKey(q);
            if (perBlock.ContainsKey(qKey)) continue;
            var faces = ResolveBlockFaces(q);
            if (faces != null)
            {
                matched++;
                perBlock[qKey] = faces;
                foreach (var f in faces)
                {
                    if (f == null) continue;
                    string tk = TileKey(f);
                    if (!uniqueTiles.ContainsKey(tk)) uniqueTiles[tk] = f;
                }
            }
        }

        if (uniqueTiles.Count == 0) return null;

        // 2. 加载去重后的纹理位图（裁剪动画长条的第一帧，并统一缩放到图集瓦片尺寸）
        var bitmaps = new Dictionary<string, Bitmap>(StringComparer.Ordinal);
        int maxTile = 16;
        try
        {
            foreach (var (tk, ft) in uniqueTiles)
            {
                var bmp = LoadTileBitmap(ft);
                if (bmp == null) continue;
                bitmaps[tk] = bmp;
                if (bmp.Width > maxTile) maxTile = bmp.Width;
            }
            if (bitmaps.Count == 0) return null;

            // 单瓦片上限 128px，防止 512x 材质包撑爆显存
            int tileSize = Math.Min(128, Math.Max(16, maxTile));
            int cols = (int)Math.Ceiling(Math.Sqrt(bitmaps.Count));
            int rows = (int)Math.Ceiling((double)bitmaps.Count / cols);
            int atlasW = cols * tileSize;
            int atlasH = rows * tileSize;

            var tileRects = new Dictionary<string, (float u0, float v0, float du, float dv)>(StringComparer.Ordinal);
            byte[] pngBytes;

            using (var atlas = new Bitmap(atlasW, atlasH, PixelFormat.Format32bppArgb))
            using (var g = Graphics.FromImage(atlas))
            {
                g.Clear(Color.Transparent);
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.CompositingMode = CompositingMode.SourceCopy;

                int idx = 0;
                foreach (var (tk, bmp) in bitmaps)
                {
                    int col = idx % cols;
                    int row = idx / cols;
                    int dx = col * tileSize;
                    int dy = row * tileSize;
                    g.DrawImage(bmp, new Rectangle(dx, dy, tileSize, tileSize), new Rectangle(0, 0, bmp.Width, bmp.Height), GraphicsUnit.Pixel);
                    // 内缩半像素防止边界采样泄漏
                    float padU = 0.001f / cols;
                    float padV = 0.001f / rows;
                    tileRects[tk] = (
                        (float)dx / atlasW + padU,
                        (float)dy / atlasH + padV,
                        (float)tileSize / atlasW - padU * 2,
                        (float)tileSize / atlasH - padV * 2);
                    idx++;
                }

                using var ms = new MemoryStream();
                atlas.Save(ms, ImageFormat.Png);
                pngBytes = ms.ToArray();
            }

            // 3. 组装返回给前端的 UV 表
            var resultFaces = new Dictionary<string, float[][]>(StringComparer.Ordinal);
            foreach (var (qKey, faces) in perBlock)
            {
                var arr = new float[6][];
                bool any = false;
                for (int i = 0; i < 6; i++)
                {
                    var f = faces[i];
                    if (f != null && tileRects.TryGetValue(TileKey(f), out var rect))
                    {
                        any = true;
                        arr[i] = new[]
                        {
                            rect.u0, rect.v0, rect.du, rect.dv,
                            f.Tint[0] / 255f, f.Tint[1] / 255f, f.Tint[2] / 255f,
                            (float)f.AlphaMode
                        };
                    }
                    else
                    {
                        arr[i] = Array.Empty<float>();
                    }
                }
                if (any) resultFaces[qKey] = arr;
            }

            return new ResolvedAtlas(atlasW, atlasH, tileSize, pngBytes, resultFaces, matched, queries.Count);
        }
        finally
        {
            foreach (var b in bitmaps.Values) b.Dispose();
        }
    }

    public static string QueryKey(BlockQuery q)
    {
        if (q.Props.Count == 0) return q.Id;
        var ps = string.Join(",", q.Props.OrderBy(k => k.Key, StringComparer.Ordinal).Select(k => $"{k.Key}={k.Value}"));
        return $"{q.Id}[{ps}]";
    }

    private static string TileKey(FaceTex f) =>
        f.OverlayKey == null ? f.Key : $"{f.Key}+{f.OverlayKey}";

    private Bitmap? LoadTileBitmap(FaceTex ft)
    {
        var baseBmp = LoadSingleSquarePng(ft.Key);
        if (baseBmp == null) return null;
        if (ft.OverlayKey == null) return baseBmp;

        var ov = LoadSingleSquarePng(ft.OverlayKey);
        if (ov == null) return baseBmp;
        try
        {
            // 将灰度草地侧边叠加层按生物群系颜色着色后叠到底图上
            int w = baseBmp.Width, h = baseBmp.Height;
            int[] tc = ft.OverlayTint ?? new[] { 121, 192, 90 };
            using var tinted = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            for (int y = 0; y < h; y++)
            {
                int sy = y * ov.Height / h;
                for (int x = 0; x < w; x++)
                {
                    int sx = x * ov.Width / w;
                    Color p = ov.GetPixel(sx, sy);
                    if (p.A == 0) continue;
                    tinted.SetPixel(x, y, Color.FromArgb(p.A, p.R * tc[0] / 255, p.G * tc[1] / 255, p.B * tc[2] / 255));
                }
            }
            using var g = Graphics.FromImage(baseBmp);
            g.CompositingMode = CompositingMode.SourceOver;
            g.DrawImage(tinted, 0, 0, w, h);
            return baseBmp;
        }
        finally
        {
            ov.Dispose();
        }
    }

    private Bitmap? LoadSingleSquarePng(string texRef)
    {
        string? assetPath = ResolveTextureAssetPath(texRef);
        if (assetPath == null) return null;
        using var s = OpenAsset(assetPath);
        if (s == null) return null;
        try
        {
            using var src = new Bitmap(s);
            int w = src.Width;
            // Minecraft 动画纹理是竖向拼帧（height 为 width 的整数倍），取第一帧
            int h = src.Height >= w && src.Height % w == 0 ? w : Math.Min(src.Width, src.Height);
            var square = new Bitmap(w, w, PixelFormat.Format32bppArgb);
            using var g = Graphics.FromImage(square);
            g.Clear(Color.Transparent);
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.DrawImage(src, new Rectangle(0, 0, w, w), new Rectangle(0, 0, w, h), GraphicsUnit.Pixel);
            return square;
        }
        catch
        {
            return null;
        }
    }

    private string? ResolveTextureAssetPath(string texRef)
    {
        var (ns, path) = SplitId(texRef);
        path = path.TrimStart('/');
        if (!path.EndsWith(".png", StringComparison.OrdinalIgnoreCase)) path += ".png";
        string p1 = $"assets/{ns}/textures/{path}";
        if (HasAsset(p1)) return p1;
        // 兼容 1.12 旧版材质包路径（blocks/ 代替 block/）
        if (path.StartsWith("block/", StringComparison.OrdinalIgnoreCase))
        {
            string p2 = $"assets/{ns}/textures/blocks/{path.Substring(6)}";
            if (HasAsset(p2)) return p2;
        }
        return null;
    }

    private static (string ns, string path) SplitId(string id)
    {
        int i = id.IndexOf(':');
        return i >= 0 ? (id[..i], id[(i + 1)..]) : ("minecraft", id);
    }

    // ---------- Blockstate + Model + 启发式解析 ----------
    private static readonly int[] WHITE = { 255, 255, 255 };
    private static readonly int[] GRASS_TINT = { 121, 192, 90 };
    private static readonly int[] OAK_LEAVES_TINT = { 89, 174, 48 };
    private static readonly int[] SPRUCE_LEAVES_TINT = { 97, 153, 97 };
    private static readonly int[] BIRCH_LEAVES_TINT = { 128, 167, 85 };
    private static readonly int[] WATER_TINT = { 63, 118, 228 };

    private FaceTex?[]? ResolveBlockFaces(BlockQuery q)
    {
        var (ns, name) = SplitId(q.Id);
        int alphaMode = AlphaModeOf(name);

        // 1. 优先通过 blockstates + models 解析（适配原版和带自定义模型的材质包）
        string?[]? faceTex = ResolveViaBlockstate(ns, name, q.Props, out int yRot);

        // 2. 若材质包仅包含 textures/ 而无 blockstates/models，走名称启发式回退
        if (faceTex == null || faceTex.All(string.IsNullOrEmpty))
        {
            faceTex = ResolveViaHeuristic(ns, name, q.Props);
            yRot = FacingToYRot(name, q.Props);
        }

        if (faceTex == null || faceTex.All(string.IsNullOrEmpty)) return null;

        // 旋转水平面：默认面序 [0:+X east, 1:-X west, 2:+Y up, 3=-Y down, 4:+Z south, 5:-Z north]
        if (yRot != 0) faceTex = RotateY(faceTex, yRot);

        // 原木/柱体横放（axis=x / axis=z）
        if (q.Props.TryGetValue("axis", out string? axis))
        {
            if (axis == "x")
                faceTex = new[] { faceTex[2], faceTex[3], faceTex[0], faceTex[1], faceTex[4], faceTex[5] };
            else if (axis == "z")
                faceTex = new[] { faceTex[0], faceTex[1], faceTex[4], faceTex[5], faceTex[2], faceTex[3] };
        }

        // 组装 FaceTex（附加生物群系着色与草方块侧面叠加层）
        var result = new FaceTex?[6];
        bool isGrass = name == "grass_block";
        string? grassOverlay = isGrass && ResolveTextureAssetPath("minecraft:block/grass_block_side_overlay") != null
            ? "minecraft:block/grass_block_side_overlay"
            : null;

        for (int i = 0; i < 6; i++)
        {
            string? key = faceTex[i];
            if (string.IsNullOrEmpty(key)) continue;
            int[] tint = TintOf(name, i);
            string? ov = (isGrass && i != 2 && i != 3) ? grassOverlay : null;
            result[i] = new FaceTex(key, tint, alphaMode, ov, ov != null ? GRASS_TINT : null);
        }
        return result;
    }

    private string?[]? ResolveViaBlockstate(string ns, string name, Dictionary<string, string> props, out int yRot)
    {
        yRot = 0;
        var doc = ReadJson($"assets/{ns}/blockstates/{name}.json");
        if (doc == null) return null;

        string? modelRef = null;
        var root = doc.RootElement;

        if (root.TryGetProperty("variants", out var variants) && variants.ValueKind == JsonValueKind.Object)
        {
            int bestScore = -1;
            JsonElement bestVal = default;
            foreach (var kv in variants.EnumerateObject())
            {
                int score = MatchVariant(kv.Name, props);
                if (score > bestScore)
                {
                    bestScore = score;
                    bestVal = kv.Value;
                }
            }
            if (bestScore >= 0) ExtractModelRef(bestVal, out modelRef, out yRot);
        }
        else if (root.TryGetProperty("multipart", out var mp) && mp.ValueKind == JsonValueKind.Array)
        {
            foreach (var part in mp.EnumerateArray())
            {
                if (part.TryGetProperty("apply", out var apply))
                {
                    ExtractModelRef(apply, out modelRef, out yRot);
                    if (!string.IsNullOrEmpty(modelRef)) break;
                }
            }
        }

        if (string.IsNullOrEmpty(modelRef)) return null;
        return ResolveModelFaces(modelRef);
    }

    private static int MatchVariant(string variantKey, Dictionary<string, string> props)
    {
        if (string.IsNullOrEmpty(variantKey)) return 0;
        int score = 0;
        foreach (string part in variantKey.Split(','))
        {
            int eq = part.IndexOf('=');
            if (eq <= 0) continue;
            string k = part[..eq];
            string v = part[(eq + 1)..];
            if (props.TryGetValue(k, out string? pv))
            {
                if (pv == v) score += 10;
                else return -1; // 明确冲突
            }
            else
            {
                score += 1; // 未指定的属性给较低分，优先匹配默认状态
            }
        }
        return score;
    }

    private static void ExtractModelRef(JsonElement el, out string? modelRef, out int yRot)
    {
        modelRef = null;
        yRot = 0;
        if (el.ValueKind == JsonValueKind.Array && el.GetArrayLength() > 0) el = el[0];
        if (el.ValueKind != JsonValueKind.Object) return;
        if (el.TryGetProperty("model", out var m) && m.ValueKind == JsonValueKind.String) modelRef = m.GetString();
        if (el.TryGetProperty("y", out var y) && y.TryGetInt32(out int yr)) yRot = ((yr % 360) + 360) % 360;
    }

    private string?[]? ResolveModelFaces(string modelRef)
    {
        var texVars = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var elemFaces = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        string? cur = modelRef;
        for (int depth = 0; depth < 12 && !string.IsNullOrEmpty(cur); depth++)
        {
            var (ns, path) = SplitId(cur);
            var doc = ReadJson($"assets/{ns}/models/{path}.json");
            if (doc == null) break;
            var root = doc.RootElement;

            if (root.TryGetProperty("textures", out var tex) && tex.ValueKind == JsonValueKind.Object)
            {
                foreach (var kv in tex.EnumerateObject())
                {
                    if (kv.Value.ValueKind == JsonValueKind.String && !texVars.ContainsKey(kv.Name))
                        texVars[kv.Name] = kv.Value.GetString()!;
                }
            }

            // 从最先定义 elements 的模型中提取 6 个面的纹理变量（跳过纯 overlay 面）
            if (elemFaces.Count == 0 && root.TryGetProperty("elements", out var elems) && elems.ValueKind == JsonValueKind.Array)
            {
                foreach (var elem in elems.EnumerateArray())
                {
                    if (!elem.TryGetProperty("faces", out var faces) || faces.ValueKind != JsonValueKind.Object) continue;
                    foreach (var f in faces.EnumerateObject())
                    {
                        if (elemFaces.ContainsKey(f.Name)) continue;
                        if (f.Value.TryGetProperty("texture", out var tv) && tv.ValueKind == JsonValueKind.String)
                        {
                            string s = tv.GetString()!;
                            if (!s.Contains("overlay", StringComparison.OrdinalIgnoreCase))
                                elemFaces[f.Name] = s;
                        }
                    }
                }
            }

            cur = root.TryGetProperty("parent", out var par) && par.ValueKind == JsonValueKind.String ? par.GetString() : null;
        }

        string? ResolveVar(string? val)
        {
            for (int guard = 0; guard < 8 && !string.IsNullOrEmpty(val) && val.StartsWith('#'); guard++)
            {
                if (!texVars.TryGetValue(val[1..], out val)) return null;
            }
            if (string.IsNullOrEmpty(val) || val.StartsWith('#')) return null;
            return ResolveTextureAssetPath(val) != null ? val : null;
        }

        string? Pick(params string[] keys)
        {
            foreach (string k in keys)
            {
                if (elemFaces.TryGetValue(k, out string? ev))
                {
                    var r = ResolveVar(ev);
                    if (r != null) return r;
                }
                if (texVars.TryGetValue(k, out string? tv))
                {
                    var r = ResolveVar(tv);
                    if (r != null) return r;
                }
            }
            return null;
        }

        string? any = Pick("all", "texture", "side", "wall", "wool", "pane", "cross", "plant", "torch", "lantern", "log", "planks", "particle");
        if (any == null)
        {
            foreach (var v in texVars.Values)
            {
                any = ResolveVar(v);
                if (any != null) break;
            }
        }

        string? east = Pick("east", "right", "side") ?? any;
        string? west = Pick("west", "left", "side") ?? any;
        string? up = Pick("up", "top", "end") ?? any;
        string? down = Pick("down", "bottom", "end") ?? up ?? any;
        string? south = Pick("south", "back", "side") ?? any;
        string? north = Pick("north", "front", "side") ?? any;

        return new[] { east, west, up, down, south, north };
    }

    private string?[]? ResolveViaHeuristic(string ns, string name, Dictionary<string, string> props)
    {
        string? TryTex(string cand)
        {
            string r = $"{ns}:block/{cand}";
            return ResolveTextureAssetPath(r) != null ? r : null;
        }

        // 常见衍生方块映射到基础材质名
        string baseName = name;
        if (name.EndsWith("_stairs")) baseName = name[..^7];
        else if (name.EndsWith("_slab")) baseName = name[..^5];
        else if (name.EndsWith("_fence_gate")) baseName = name[..^11];
        else if (name.EndsWith("_fence")) baseName = name[..^6];
        else if (name.EndsWith("_wall")) baseName = name[..^5];
        else if (name.EndsWith("_carpet")) baseName = name[..^7] + "_wool";
        else if (name.EndsWith("_pressure_plate")) baseName = name[..^15];
        else if (name.EndsWith("_button")) baseName = name[..^7];
        else if (name == "glass_pane") baseName = "glass";
        else if (name.EndsWith("_stained_glass_pane")) baseName = name[..^5];

        // 门分上下两半
        if (name.EndsWith("_door"))
        {
            string half = props.TryGetValue("half", out var h) && h == "upper" ? "top" : "bottom";
            string? d = TryTex($"{name}_{half}") ?? TryTex(name);
            return d != null ? new[] { d, d, d, d, d, d } : null;
        }

        // 尝试精确名和基础名（含 _planks / _bricks / s 复数变体）
        string[] cands = { name, baseName, baseName + "_planks", baseName + "s", baseName + "_bricks", baseName + "_block" };
        foreach (string c in cands.Distinct())
        {
            string? direct = TryTex(c);
            string? top = TryTex(c + "_top") ?? TryTex(c + "_end");
            string? bot = TryTex(c + "_bottom") ?? top;
            string? side = TryTex(c + "_side") ?? direct;
            string? front = TryTex(c + "_front") ?? side;
            if (direct != null || top != null || side != null || front != null)
            {
                string? fb = direct ?? side ?? top ?? front;
                return new[] { side ?? fb, side ?? fb, top ?? fb, bot ?? fb, side ?? fb, front ?? fb };
            }
        }
        return null;
    }

    private static int FacingToYRot(string name, Dictionary<string, string> props)
    {
        if (!props.TryGetValue("facing", out string? f)) return 0;
        return f switch { "east" => 90, "south" => 180, "west" => 270, _ => 0 };
    }

    private static string?[] RotateY(string?[] f, int yRot)
    {
        // 面序: 0=east(+X), 1=west(-X), 2=up(+Y), 3=down(-Y), 4=south(+Z), 5=north(-Z)
        // 顺时针旋转 yRot 度（俯视）：north→east→south→west
        return yRot switch
        {
            90 => new[] { f[5], f[4], f[2], f[3], f[0], f[1] },
            180 => new[] { f[1], f[0], f[2], f[3], f[5], f[4] },
            270 => new[] { f[4], f[5], f[2], f[3], f[1], f[0] },
            _ => f,
        };
    }

    private static int AlphaModeOf(string name)
    {
        if (name == "water" || name == "ice" || name.EndsWith("stained_glass") || name.EndsWith("stained_glass_pane") || name == "slime_block" || name == "honey_block")
            return 2; // 半透明
        if (name == "glass" || name == "glass_pane" || name.EndsWith("_leaves") || name.EndsWith("_door") || name.EndsWith("_trapdoor")
            || name == "iron_bars" || name == "ladder" || name == "vine" || name == "lily_pad" || name == "cobweb"
            || name.Contains("torch") || name.Contains("lantern") || name == "chain" || name.Contains("rail")
            || name == "poppy" || name == "dandelion" || name.Contains("tulip") || name.Contains("grass") || name.Contains("fern") || name.EndsWith("_sapling"))
            return 1; // 镂空 cutout
        return 0;
    }

    private static int[] TintOf(string name, int faceIndex)
    {
        if (name == "grass_block") return faceIndex == 2 ? GRASS_TINT : WHITE;
        if (name == "spruce_leaves") return SPRUCE_LEAVES_TINT;
        if (name == "birch_leaves") return BIRCH_LEAVES_TINT;
        if (name.EndsWith("_leaves") && name != "cherry_leaves" && name != "azalea_leaves" && name != "flowering_azalea_leaves")
            return OAK_LEAVES_TINT;
        if (name == "short_grass" || name == "tall_grass" || name == "grass" || name == "fern" || name == "large_fern" || name == "vine" || name == "lily_pad" || name == "sugar_cane")
            return GRASS_TINT;
        if (name == "water") return WATER_TINT;
        return WHITE;
    }

    public void Dispose() => Clear();
}
