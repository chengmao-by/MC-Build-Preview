using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO.Compression;
using System.Text.Json;

namespace McBuildPreview;

/// <summary>
/// 资源包管理器：支持加载 Minecraft 原版 .jar、外置 .zip 材质包或解压目录，
/// 真实解析 blockstates (variants + multipart + x/y旋转) 与 models (parent 链 + elements 精确几何与 UV)，
/// 并将当前图纸用到的纹理打包成一张图集。
/// </summary>
internal sealed class PackManager : IDisposable
{
    public sealed record PackInfo(string Path, string Name, string Kind, bool Valid, string? Error);
    public sealed record BlockQuery(string Id, string Name, Dictionary<string, string> Props);

    // 单个精细模型立方体元素（当方块不是标准 1x1x1 完整方块时下发给前端）
    public sealed record ResolvedElement(
        float[] From,          // [x0, y0, z0] in 0..1
        float[] To,            // [x1, y1, z1] in 0..1
        float[]? Rot,          // null 或 [ox, oy, oz, axisIdx(0=x,1=y,2=z), angleRad]
        // 6 个面 [+X,-X,+Y,-Y,+Z,-Z]：空数组表示该面不渲染；否则 [tileU0,tileV0,tileDU,tileDV, uv0,uv1,uv2,uv3, tintR,tintG,tintB, alphaMode, texRotDeg]
        float[][] Faces);

    public sealed record ResolvedAtlas(
        int AtlasWidth,
        int AtlasHeight,
        int TileSize,
        byte[] PngBytes,
        Dictionary<string, float[][]> Faces,                  // 完整方块与回退方块的 6 面图集 UV
        Dictionary<string, ResolvedElement[]> Elements,       // 非完整方块的精确 Minecraft 模型元素
        int MatchedCount,
        int TotalCount);

    private sealed class PackSource : IDisposable
    {
        public string Path { get; }
        public string Name { get; }
        public string Kind { get; }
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
                    _entries[entry.FullName.Replace('\\', '/').TrimStart('/')] = entry;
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
            if (_entries != null) return _entries.TryGetValue(relPath, out var entry) ? entry.Open() : null;
            string full = System.IO.Path.Combine(Path, relPath.Replace('/', System.IO.Path.DirectorySeparatorChar));
            return File.Exists(full) ? File.OpenRead(full) : null;
        }

        public void Dispose() => _zip?.Dispose();
    }

    private readonly List<PackSource> _packs = new();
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

    public static List<PackInfo> ScanLocalVanilla()
    {
        var found = new List<PackInfo>();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var roots = new List<string>();
        string appData = Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData);
        if (!string.IsNullOrEmpty(appData)) roots.Add(Path.Combine(appData, ".minecraft", "versions"));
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
                    try
                    {
                        using var zip = ZipFile.OpenRead(jar);
                        if (zip.GetEntry("assets/minecraft/textures/block/stone.png") != null
                            || zip.GetEntry("assets/minecraft/textures/blocks/stone.png") != null)
                            found.Add(new PackInfo(jar, verName + ".jar", "jar", true, null));
                    }
                    catch { }
                }
            }
            catch { }
        }
        found.Sort((a, b) => string.Compare(b.Name, a.Name, StringComparison.OrdinalIgnoreCase));
        return found;
    }

    // ---------- 资源读取 ----------
    private Stream? OpenAsset(string relPath)
    {
        foreach (var p in _packs) { var s = p.Open(relPath); if (s != null) return s; }
        return null;
    }

    private bool HasAsset(string relPath)
    {
        foreach (var p in _packs) if (p.Exists(relPath)) return true;
        return false;
    }

    private JsonDocument? ReadJson(string relPath)
    {
        if (_jsonCache.TryGetValue(relPath, out var cached)) return cached;
        using var s = OpenAsset(relPath);
        if (s == null) { _jsonCache[relPath] = null; return null; }
        try { var doc = JsonDocument.Parse(s); _jsonCache[relPath] = doc; return doc; }
        catch { _jsonCache[relPath] = null; return null; }
    }

    // ---------- 内部模型元素结构 ----------
    private sealed record FaceTex(string Key, int[] Tint, int AlphaMode, string? OverlayKey = null, int[]? OverlayTint = null);
    private sealed record RawFace(FaceTex Tex, float[] Uv, int RotDeg);
    private sealed record RawElem(float[] From, float[] To, float[]? Rot, RawFace?[] Faces); // 0=+X,1=-X,2=+Y,3=-Y,4=+Z,5=-Z

    private static readonly int[] WHITE = { 255, 255, 255 };
    private static readonly int[] GRASS_TINT = { 121, 192, 90 };
    private static readonly int[] OAK_LEAVES_TINT = { 89, 174, 48 };
    private static readonly int[] SPRUCE_LEAVES_TINT = { 97, 153, 97 };
    private static readonly int[] BIRCH_LEAVES_TINT = { 128, 167, 85 };
    private static readonly int[] WATER_TINT = { 63, 118, 228 };

    public ResolvedAtlas? BuildAtlas(IReadOnlyList<BlockQuery> queries)
    {
        if (_packs.Count == 0 || queries.Count == 0) return null;

        var perBlockFaces = new Dictionary<string, FaceTex?[]>(StringComparer.Ordinal);
        var perBlockElems = new Dictionary<string, List<RawElem>>(StringComparer.Ordinal);
        var uniqueTiles = new Dictionary<string, FaceTex>(StringComparer.Ordinal);
        int matched = 0;

        void RegisterTile(FaceTex? f)
        {
            if (f == null) return;
            string tk = TileKey(f);
            if (!uniqueTiles.ContainsKey(tk)) uniqueTiles[tk] = f;
        }

        foreach (var q in queries)
        {
            string qKey = QueryKey(q);
            if (perBlockFaces.ContainsKey(qKey) || perBlockElems.ContainsKey(qKey)) continue;

            var (faces, elems) = ResolveBlock(q);
            if (elems != null && elems.Count > 0)
            {
                matched++;
                perBlockElems[qKey] = elems;
                foreach (var el in elems)
                    foreach (var rf in el.Faces)
                        if (rf != null) RegisterTile(rf.Tex);
            }
            if (faces != null)
            {
                if (elems == null || elems.Count == 0) matched++;
                perBlockFaces[qKey] = faces;
                foreach (var f in faces) RegisterTile(f);
            }
        }

        if (uniqueTiles.Count == 0) return null;

        // 加载并打包纹理图集
        var bitmaps = new Dictionary<string, Bitmap>(StringComparer.Ordinal);
        var detectedAlpha = new Dictionary<string, int>(StringComparer.Ordinal);
        int maxTile = 16;
        try
        {
            foreach (var (tk, ft) in uniqueTiles)
            {
                var bmp = LoadTileBitmap(ft, out int alphaKind);
                if (bmp == null) continue;
                bitmaps[tk] = bmp;
                detectedAlpha[tk] = alphaKind;
                if (bmp.Width > maxTile) maxTile = bmp.Width;
            }
            if (bitmaps.Count == 0) return null;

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
                    int col = idx % cols, row = idx / cols;
                    int dx = col * tileSize, dy = row * tileSize;
                    g.DrawImage(bmp, new Rectangle(dx, dy, tileSize, tileSize), new Rectangle(0, 0, bmp.Width, bmp.Height), GraphicsUnit.Pixel);
                    float padU = 0.001f / cols, padV = 0.001f / rows;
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

            // 1. 完整方块/回退方块 6 面 UV
            var resultFaces = new Dictionary<string, float[][]>(StringComparer.Ordinal);
            foreach (var (qKey, faces) in perBlockFaces)
            {
                var arr = new float[6][];
                bool any = false;
                for (int i = 0; i < 6; i++)
                {
                    var f = faces[i];
                    if (f != null && tileRects.TryGetValue(TileKey(f), out var rect))
                    {
                        any = true;
                        int am = f.AlphaMode;
                        if (am == 0 && detectedAlpha.TryGetValue(TileKey(f), out int da) && da > 0) am = da;
                        arr[i] = new[]
                        {
                            rect.u0, rect.v0, rect.du, rect.dv,
                            f.Tint[0] / 255f, f.Tint[1] / 255f, f.Tint[2] / 255f, (float)am
                        };
                    }
                    else arr[i] = Array.Empty<float>();
                }
                if (any) resultFaces[qKey] = arr;
            }

            // 2. 精确非完整方块元素列表
            var resultElems = new Dictionary<string, ResolvedElement[]>(StringComparer.Ordinal);
            foreach (var (qKey, list) in perBlockElems)
            {
                var outList = new List<ResolvedElement>(list.Count);
                foreach (var el in list)
                {
                    var ef = new float[6][];
                    bool anyFace = false;
                    for (int i = 0; i < 6; i++)
                    {
                        var rf = el.Faces[i];
                        if (rf != null && tileRects.TryGetValue(TileKey(rf.Tex), out var rect))
                        {
                            anyFace = true;
                            int am = rf.Tex.AlphaMode;
                            if (am == 0 && detectedAlpha.TryGetValue(TileKey(rf.Tex), out int da) && da > 0) am = da;
                            ef[i] = new[]
                            {
                                rect.u0, rect.v0, rect.du, rect.dv,
                                rf.Uv[0], rf.Uv[1], rf.Uv[2], rf.Uv[3],
                                rf.Tex.Tint[0] / 255f, rf.Tex.Tint[1] / 255f, rf.Tex.Tint[2] / 255f,
                                (float)am, (float)rf.RotDeg
                            };
                        }
                        else ef[i] = Array.Empty<float>();
                    }
                    if (anyFace) outList.Add(new ResolvedElement(el.From, el.To, el.Rot, ef));
                }
                if (outList.Count > 0) resultElems[qKey] = outList.ToArray();
            }

            return new ResolvedAtlas(atlasW, atlasH, tileSize, pngBytes, resultFaces, resultElems, matched, queries.Count);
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

    private static string TileKey(FaceTex f) => f.OverlayKey == null ? f.Key : $"{f.Key}+{f.OverlayKey}";

    // ---------- 方块解析入口 ----------
    private (FaceTex?[]? faces, List<RawElem>? elems) ResolveBlock(BlockQuery q)
    {
        var (ns, name) = SplitId(q.Id);
        int alphaMode = AlphaModeOf(name);

        // 1. 尝试解析真实 blockstates + models（含 variants、multipart 与 elements）
        var applied = ResolveBlockstateApplies(ns, name, q.Props);
        if (applied.Count > 0)
        {
            var allElems = new List<RawElem>();
            bool isSimpleFullCube = applied.Count == 1;
            FaceTex?[]? simpleFaces = null;

            foreach (var (modelRef, xRot, yRot) in applied)
            {
                var (mElems, fallbackFaces) = ParseModel(modelRef, name, alphaMode);
                if (mElems.Count > 0)
                {
                    foreach (var el in mElems)
                        allElems.Add(TransformElement(el, xRot, yRot));
                }
                else if (fallbackFaces != null && simpleFaces == null)
                {
                    // 例如箱子/床/告示牌等实体方块（models/block 里只有 particle，没有 elements）
                    simpleFaces = yRot != 0 ? RotateY(fallbackFaces, yRot) : fallbackFaces;
                    isSimpleFullCube = false;
                }
            }

            // 判断是否为单一标准 1x1x1 完整立方体（走高性能完整方块面剔除 + 烘焙 AO 快路径）
            if (isSimpleFullCube && allElems.Count == 1 && IsUnitFullCube(allElems[0]))
            {
                var e0 = allElems[0];
                var ft = new FaceTex?[6];
                for (int i = 0; i < 6; i++) ft[i] = e0.Faces[i]?.Tex;
                // 草方块侧面叠加层合成
                if (name == "grass_block") ApplyGrassOverlay(ft);
                return (ft, null);
            }

            // 特殊处理草方块（原版草方块模型有 2 个重叠立方体：底图 + overlay），走完整方块快路径并合成 overlay
            if (name == "grass_block" && allElems.Count >= 1)
            {
                var e0 = allElems[0];
                var ft = new FaceTex?[6];
                for (int i = 0; i < 6; i++) ft[i] = e0.Faces[i]?.Tex;
                ApplyGrassOverlay(ft);
                return (ft, null);
            }

            if (allElems.Count > 0) return (null, allElems);
            var entElems = BuildEntityElements(name, q.Props, simpleFaces);
            if (entElems != null && entElems.Count > 0) return (null, entElems);
            if (simpleFaces != null) return (simpleFaces, null);
        }

        // 2. 回退：纯贴图材质包（无 blockstates/models）
        var hFaces = ResolveViaHeuristic(ns, name, q.Props, alphaMode);
        if (hFaces != null)
        {
            int yRot = FacingToYRot(q.Props);
            if (yRot != 0) hFaces = RotateY(hFaces, yRot);
            if (q.Props.TryGetValue("axis", out string? axis))
            {
                if (axis == "x") hFaces = new[] { hFaces[2], hFaces[3], hFaces[0], hFaces[1], hFaces[4], hFaces[5] };
                else if (axis == "z") hFaces = new[] { hFaces[0], hFaces[1], hFaces[4], hFaces[5], hFaces[2], hFaces[3] };
            }
            if (name == "grass_block") ApplyGrassOverlay(hFaces);
            return (hFaces, null);
        }
        return (null, null);
    }

    private void ApplyGrassOverlay(FaceTex?[] ft)
    {
        if (ResolveTextureAssetPath("minecraft:block/grass_block_side_overlay") == null) return;
        for (int i = 0; i < 6; i++)
        {
            if (i == 2 && ft[i] != null) ft[i] = ft[i]! with { Tint = GRASS_TINT };
            else if (i != 2 && i != 3 && ft[i] != null)
                ft[i] = ft[i]! with { OverlayKey = "minecraft:block/grass_block_side_overlay", OverlayTint = GRASS_TINT };
        }
    }

    private static bool IsUnitFullCube(RawElem el)
    {
        if (el.Rot != null) return false;
        const float eps = 0.001f;
        if (Math.Abs(el.From[0]) > eps || Math.Abs(el.From[1]) > eps || Math.Abs(el.From[2]) > eps) return false;
        if (Math.Abs(el.To[0] - 1f) > eps || Math.Abs(el.To[1] - 1f) > eps || Math.Abs(el.To[2] - 1f) > eps) return false;
        for (int i = 0; i < 6; i++)
        {
            var f = el.Faces[i];
            if (f == null || f.RotDeg != 0) return false;
            if (Math.Abs(f.Uv[0]) > eps || Math.Abs(f.Uv[1]) > eps || Math.Abs(f.Uv[2] - 1f) > eps || Math.Abs(f.Uv[3] - 1f) > eps) return false;
        }
        return true;
    }

    // ---------- Blockstate 解析（支持 variants + multipart 条件求值） ----------
    private List<(string model, int xRot, int yRot)> ResolveBlockstateApplies(string ns, string name, Dictionary<string, string> props)
    {
        var result = new List<(string, int, int)>();
        var doc = ReadJson($"assets/{ns}/blockstates/{name}.json");
        if (doc == null) return result;
        var root = doc.RootElement;

        if (root.TryGetProperty("variants", out var variants) && variants.ValueKind == JsonValueKind.Object)
        {
            int bestScore = -1;
            JsonElement bestVal = default;
            foreach (var kv in variants.EnumerateObject())
            {
                int score = MatchVariant(kv.Name, props);
                if (score > bestScore) { bestScore = score; bestVal = kv.Value; }
            }
            if (bestScore >= 0 && TryExtractApply(bestVal, out var ap)) result.Add(ap);
        }
        else if (root.TryGetProperty("multipart", out var mp) && mp.ValueKind == JsonValueKind.Array)
        {
            foreach (var part in mp.EnumerateArray())
            {
                if (part.TryGetProperty("when", out var when) && !EvalWhen(when, props)) continue;
                if (part.TryGetProperty("apply", out var apply) && TryExtractApply(apply, out var ap))
                    result.Add(ap);
            }
            // 若属性未写全导致 multipart 一个都没命中，回退取第一个 unconditional / 第一项
            if (result.Count == 0)
            {
                foreach (var part in mp.EnumerateArray())
                {
                    if (part.TryGetProperty("apply", out var apply) && TryExtractApply(apply, out var ap))
                    { result.Add(ap); break; }
                }
            }
        }
        return result;
    }

    private static bool EvalWhen(JsonElement when, Dictionary<string, string> props)
    {
        if (when.ValueKind != JsonValueKind.Object) return true;
        if (when.TryGetProperty("OR", out var orArr) && orArr.ValueKind == JsonValueKind.Array)
        {
            foreach (var sub in orArr.EnumerateArray()) if (EvalWhen(sub, props)) return true;
            return false;
        }
        if (when.TryGetProperty("AND", out var andArr) && andArr.ValueKind == JsonValueKind.Array)
        {
            foreach (var sub in andArr.EnumerateArray()) if (!EvalWhen(sub, props)) return false;
            return true;
        }
        foreach (var kv in when.EnumerateObject())
        {
            string expected = kv.Value.ValueKind == JsonValueKind.String ? kv.Value.GetString()! : kv.Value.ToString().ToLowerInvariant();
            string actual = props.TryGetValue(kv.Name, out var pv) ? pv : DefaultPropValue(kv.Name);
            bool ok = false;
            foreach (string opt in expected.Split('|'))
                if (string.Equals(actual, opt, StringComparison.OrdinalIgnoreCase)) { ok = true; break; }
            if (!ok) return false;
        }
        return true;
    }

    private static string DefaultPropValue(string key) => key switch
    {
        "up" => "true",
        "north" or "south" or "east" or "west" or "down" => "false",
        _ => ""
    };

    private static int MatchVariant(string variantKey, Dictionary<string, string> props)
    {
        if (string.IsNullOrEmpty(variantKey)) return 0;
        int score = 0;
        foreach (string part in variantKey.Split(','))
        {
            int eq = part.IndexOf('=');
            if (eq <= 0) continue;
            string k = part[..eq], v = part[(eq + 1)..];
            if (props.TryGetValue(k, out string? pv))
            {
                if (pv == v) score += 10;
                else return -1;
            }
            else
            {
                // 倾向于匹配常见默认状态（如 open=false, hanging=false, lit=false, half=lower/bottom）
                score += (v is "false" or "none" or "bottom" or "lower" or "straight" or "north" or "floor" or "foot" or "1") ? 2 : 1;
            }
        }
        return score;
    }

    private static bool TryExtractApply(JsonElement el, out (string model, int xRot, int yRot) res)
    {
        res = default;
        if (el.ValueKind == JsonValueKind.Array && el.GetArrayLength() > 0) el = el[0];
        if (el.ValueKind != JsonValueKind.Object) return false;
        if (!el.TryGetProperty("model", out var m) || m.ValueKind != JsonValueKind.String) return false;
        int xr = el.TryGetProperty("x", out var x) && x.TryGetInt32(out int xv) ? ((xv % 360) + 360) % 360 : 0;
        int yr = el.TryGetProperty("y", out var y) && y.TryGetInt32(out int yv) ? ((yv % 360) + 360) % 360 : 0;
        res = (m.GetString()!, xr, yr);
        return true;
    }

    // ---------- Model parent 链 + elements 解析 ----------
    private (List<RawElem> elems, FaceTex?[]? fallback) ParseModel(string modelRef, string blockName, int alphaMode)
    {
        var texVars = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        JsonElement? elemsNode = null;

        string? cur = modelRef;
        for (int depth = 0; depth < 14 && !string.IsNullOrEmpty(cur); depth++)
        {
            var (ns, path) = SplitId(cur);
            var doc = ReadJson($"assets/{ns}/models/{path}.json");
            if (doc == null) break;
            var root = doc.RootElement;

            if (root.TryGetProperty("textures", out var tex) && tex.ValueKind == JsonValueKind.Object)
            {
                foreach (var kv in tex.EnumerateObject())
                    if (kv.Value.ValueKind == JsonValueKind.String && !texVars.ContainsKey(kv.Name))
                        texVars[kv.Name] = kv.Value.GetString()!;
            }
            if (elemsNode == null && root.TryGetProperty("elements", out var elArr) && elArr.ValueKind == JsonValueKind.Array)
                elemsNode = elArr;

            cur = root.TryGetProperty("parent", out var par) && par.ValueKind == JsonValueKind.String ? par.GetString() : null;
        }

        string? ResolveVar(string? val)
        {
            for (int g = 0; g < 8 && !string.IsNullOrEmpty(val) && val.StartsWith('#'); g++)
                if (!texVars.TryGetValue(val[1..], out val)) return null;
            if (string.IsNullOrEmpty(val) || val.StartsWith('#')) return null;
            return ResolveTextureAssetPath(val) != null ? val : null;
        }

        var rawElems = new List<RawElem>();
        if (elemsNode != null)
        {
            foreach (var el in elemsNode.Value.EnumerateArray())
            {
                if (!el.TryGetProperty("from", out var fr) || !el.TryGetProperty("to", out var to)) continue;
                float[] f3 = { fr[0].GetSingle() / 16f, fr[1].GetSingle() / 16f, fr[2].GetSingle() / 16f };
                float[] t3 = { to[0].GetSingle() / 16f, to[1].GetSingle() / 16f, to[2].GetSingle() / 16f };
                float[]? rot = null;
                if (el.TryGetProperty("rotation", out var rEl) && rEl.ValueKind == JsonValueKind.Object)
                {
                    float ox = 0.5f, oy = 0.5f, oz = 0.5f;
                    if (rEl.TryGetProperty("origin", out var oEl) && oEl.GetArrayLength() == 3)
                    { ox = oEl[0].GetSingle() / 16f; oy = oEl[1].GetSingle() / 16f; oz = oEl[2].GetSingle() / 16f; }
                    int ax = 1;
                    if (rEl.TryGetProperty("axis", out var aEl) && aEl.GetString() is string astr)
                        ax = astr == "x" ? 0 : astr == "z" ? 2 : 1;
                    float ang = rEl.TryGetProperty("angle", out var anEl) ? anEl.GetSingle() * (MathF.PI / 180f) : 0f;
                    if (MathF.Abs(ang) > 1e-4f) rot = new[] { ox, oy, oz, (float)ax, ang };
                }

                var faces = new RawFace?[6];
                if (el.TryGetProperty("faces", out var fObj) && fObj.ValueKind == JsonValueKind.Object)
                {
                    foreach (var kv in fObj.EnumerateObject())
                    {
                        int fi = FaceNameToIndex(kv.Name);
                        if (fi < 0) continue;
                        var fv = kv.Value;
                        if (!fv.TryGetProperty("texture", out var tv) || tv.ValueKind != JsonValueKind.String) continue;
                        string? texKey = ResolveVar(tv.GetString());
                        if (texKey == null) continue;

                        float[] uv;
                        if (fv.TryGetProperty("uv", out var uvEl) && uvEl.ValueKind == JsonValueKind.Array && uvEl.GetArrayLength() == 4)
                            uv = new[] { uvEl[0].GetSingle() / 16f, uvEl[1].GetSingle() / 16f, uvEl[2].GetSingle() / 16f, uvEl[3].GetSingle() / 16f };
                        else
                            uv = AutoUvForFace(fi, f3, t3);

                        int frot = fv.TryGetProperty("rotation", out var frEl) && frEl.TryGetInt32(out int frv) ? ((frv % 360) + 360) % 360 : 0;
                        bool hasTint = fv.TryGetProperty("tintindex", out var tiEl) && tiEl.TryGetInt32(out int tiv) && tiv >= 0;
                        int[] tint = hasTint ? TintOf(blockName, fi) : WHITE;
                        faces[fi] = new RawFace(new FaceTex(texKey, tint, alphaMode), uv, frot);
                    }
                }
                rawElems.Add(new RawElem(f3, t3, rot, faces));
            }
            return (rawElems, null);
        }

        // 无 elements（例如箱子/床/告示牌/旗帜），取 particle 或任意贴图作为回退
        string? any = null;
        foreach (string k in new[] { "all", "texture", "particle" })
            if (texVars.TryGetValue(k, out var v) && (any = ResolveVar(v)) != null) break;
        if (any == null)
            foreach (var v in texVars.Values) if ((any = ResolveVar(v)) != null) break;
        if (any == null) return (rawElems, null);

        var fb = new FaceTex?[6];
        for (int i = 0; i < 6; i++) fb[i] = new FaceTex(any, TintOf(blockName, i), alphaMode);
        return (rawElems, fb);
    }

    private static int FaceNameToIndex(string name) => name switch
    {
        "east" => 0,
        "west" => 1,
        "up" => 2,
        "down" => 3,
        "south" => 4,
        "north" => 5,
        _ => -1,
    };

    private static float[] AutoUvForFace(int fi, float[] f, float[] t) => fi switch
    {
        0 => new[] { 1f - t[2], 1f - t[1], 1f - f[2], 1f - f[1] }, // +X east
        1 => new[] { f[2], 1f - t[1], t[2], 1f - f[1] },           // -X west
        2 => new[] { f[0], f[2], t[0], t[2] },                     // +Y up
        3 => new[] { f[0], 1f - t[2], t[0], 1f - f[2] },           // -Y down
        4 => new[] { f[0], 1f - t[1], t[0], 1f - f[1] },           // +Z south
        _ => new[] { 1f - t[0], 1f - t[1], 1f - f[0], 1f - f[1] }, // -Z north
    };

    // ---------- Blockstate X / Y 旋转变换 ----------
    private static RawElem TransformElement(RawElem el, int xRot, int yRot)
    {
        if (xRot == 0 && yRot == 0) return el;
        float[] f = (float[])el.From.Clone(), t = (float[])el.To.Clone();
        float[]? rot = el.Rot != null ? (float[])el.Rot.Clone() : null;
        RawFace?[] faces = (RawFace?[])el.Faces.Clone();

        for (int s = 0; s < (xRot / 90) % 4; s++)
        {
            // X +90°: (x, y, z) -> (x, z, 1 - y)
            RotPtX90(f); RotPtX90(t); NormalizeBox(f, t);
            if (rot != null)
            {
                RotPtX90(rot);
                if ((int)rot[3] == 1) { rot[3] = 2; rot[4] = -rot[4]; }
                else if ((int)rot[3] == 2) { rot[3] = 1; }
            }
            // 面映射: 0=east,1=west,2=up,3=down,4=south,5=north
            // X+90: up(+Y)->north(-Z), north(-Z)->down(-Y), down(-Y)->south(+Z), south(+Z)->up(+Y)
            faces = new[] { faces[0], faces[1], faces[4], faces[5], faces[3], faces[2] };
        }

        for (int s = 0; s < (yRot / 90) % 4; s++)
        {
            // Y +90° (俯视顺时针): (x, y, z) -> (1 - z, y, x)
            RotPtY90(f); RotPtY90(t); NormalizeBox(f, t);
            if (rot != null)
            {
                RotPtY90(rot);
                if ((int)rot[3] == 0) { rot[3] = 2; }
                else if ((int)rot[3] == 2) { rot[3] = 0; rot[4] = -rot[4]; }
            }
            // Y+90: north(5)->east(0), east(0)->south(4), south(4)->west(1), west(1)->north(5)
            // 同步旋转 up(+Y) / down(-Y) 面的贴图朝向（修复楼梯、原木横放、铁轨、中继器顶面方向）
            var upF = faces[2] != null ? faces[2]! with { RotDeg = (faces[2]!.RotDeg + 90) % 360 } : null;
            var dnF = faces[3] != null ? faces[3]! with { RotDeg = (faces[3]!.RotDeg + 270) % 360 } : null;
            faces = new[] { faces[5], faces[4], upF, dnF, faces[0], faces[1] };
        }

        return new RawElem(f, t, rot, faces);
    }

    private static void RotPtX90(float[] p) { float y = p[1], z = p[2]; p[1] = z; p[2] = 1f - y; }
    private static void RotPtY90(float[] p) { float x = p[0], z = p[2]; p[0] = 1f - z; p[2] = x; }
    private static void NormalizeBox(float[] f, float[] t)
    {
        for (int i = 0; i < 3; i++) if (f[i] > t[i]) (f[i], t[i]) = (t[i], f[i]);
    }

    // ---------- 纹理位图加载与透明度自动检测 ----------
    private Bitmap? LoadTileBitmap(FaceTex ft, out int detectedAlpha)
    {
        detectedAlpha = 0;
        var baseBmp = LoadSingleSquarePng(ft.Key);
        if (baseBmp == null) return null;
        if (ft.OverlayKey != null)
        {
            var ov = LoadSingleSquarePng(ft.OverlayKey);
            if (ov != null)
            {
                try
                {
                    int w = baseBmp.Width, h = baseBmp.Height;
                    int[] tc = ft.OverlayTint ?? GRASS_TINT;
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
                }
                finally { ov.Dispose(); }
            }
        }
        bool hasHole = false, hasSemi = false;
        int step = Math.Max(1, baseBmp.Width / 16);
        for (int y = 0; y < baseBmp.Height; y += step)
            for (int x = 0; x < baseBmp.Width; x += step)
            {
                byte a = baseBmp.GetPixel(x, y).A;
                if (a < 20) hasHole = true;
                else if (a < 235) hasSemi = true;
            }
        detectedAlpha = hasSemi && !hasHole ? 2 : (hasHole ? 1 : 0);
        return baseBmp;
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
            int h = src.Height >= w && src.Height % w == 0 ? w : Math.Min(src.Width, src.Height);
            var square = new Bitmap(w, w, PixelFormat.Format32bppArgb);
            using var g = Graphics.FromImage(square);
            g.Clear(Color.Transparent);
            g.InterpolationMode = InterpolationMode.NearestNeighbor;
            g.DrawImage(src, new Rectangle(0, 0, w, w), new Rectangle(0, 0, w, h), GraphicsUnit.Pixel);
            return square;
        }
        catch { return null; }
    }

    private string? ResolveTextureAssetPath(string texRef)
    {
        var (ns, path) = SplitId(texRef);
        path = path.TrimStart('/');
        if (!path.EndsWith(".png", StringComparison.OrdinalIgnoreCase)) path += ".png";
        string p1 = $"assets/{ns}/textures/{path}";
        if (HasAsset(p1)) return p1;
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

    private FaceTex?[]? ResolveViaHeuristic(string ns, string name, Dictionary<string, string> props, int alphaMode)
    {
        string? TryTex(string cand) { string r = $"{ns}:block/{cand}"; return ResolveTextureAssetPath(r) != null ? r : null; }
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

        if (name.EndsWith("_door"))
        {
            string half = props.TryGetValue("half", out var h) && h == "upper" ? "top" : "bottom";
            string? d = TryTex($"{name}_{half}") ?? TryTex(name);
            return d != null ? Enumerable.Range(0, 6).Select(i => new FaceTex(d, TintOf(name, i), alphaMode)).ToArray() : null;
        }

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
                string fb = (direct ?? side ?? top ?? front)!;
                string[] ks = { side ?? fb, side ?? fb, top ?? fb, bot ?? fb, side ?? fb, front ?? fb };
                return ks.Select((k, i) => new FaceTex(k, TintOf(name, i), alphaMode)).ToArray();
            }
        }
        return null;
    }

    private static int FacingToYRot(Dictionary<string, string> props) =>
        props.TryGetValue("facing", out string? f) ? f switch { "east" => 90, "south" => 180, "west" => 270, _ => 0 } : 0;

    /// <summary>为原版 models/block 中缺少 elements 的方块实体（床、箱子、告示牌、旗帜）生成精细多部件模型。</summary>
    private List<RawElem>? BuildEntityElements(string name, Dictionary<string, string> props, FaceTex?[]? fb)
    {
        if (fb == null || fb[0] == null) return null;
        FaceTex mainTex = fb[0]!;
        RawElem MakeBox(float x0, float y0, float z0, float x1, float y1, float z1, FaceTex tex, float[]? rot = null)
        {
            float[] f = { x0 / 16f, y0 / 16f, z0 / 16f }, t = { x1 / 16f, y1 / 16f, z1 / 16f };
            var fs = new RawFace?[6];
            for (int i = 0; i < 6; i++) fs[i] = new RawFace(tex, AutoUvForFace(i, f, t), 0);
            return new RawElem(f, t, rot, fs);
        }
        FaceTex OrTex(string cand, FaceTex fallback) =>
            ResolveTextureAssetPath(cand) != null ? new FaceTex(cand, WHITE, 0) : fallback;

        int yRot = FacingToYRot(props);
        if (name.EndsWith("_bed"))
        {
            var wood = OrTex("minecraft:block/oak_planks", mainTex);
            var white = OrTex("minecraft:block/white_wool", mainTex);
            bool isHead = props.TryGetValue("part", out var pt) && pt == "head";
            var list = new List<RawElem>
            {
                MakeBox(0, 3, 0, 16, 9, 16, mainTex),
                // 两侧木腿
                MakeBox(0, 0, isHead ? 0 : 13, 3, 3, isHead ? 3 : 16, wood),
                MakeBox(13, 0, isHead ? 0 : 13, 16, 3, isHead ? 3 : 16, wood),
            };
            if (isHead) list.Add(MakeBox(1, 9, 1, 15, 10.5f, 7, white)); // 白色枕头
            return list.Select(e => TransformElement(e, 0, yRot)).ToList();
        }
        if (name == "chest" || name == "trapped_chest" || name == "ender_chest")
        {
            var latch = OrTex(name == "ender_chest" ? "minecraft:block/gold_block" : "minecraft:block/iron_block", mainTex);
            var list = new List<RawElem>
            {
                MakeBox(1, 0, 1, 15, 10, 15, mainTex),
                MakeBox(1, 10.2f, 1, 15, 14, 15, mainTex),
                MakeBox(7, 7, 0.2f, 9, 11, 1.4f, latch), // 正面锁扣（默认朝北，按 facing 旋转）
            };
            return list.Select(e => TransformElement(e, 0, yRot)).ToList();
        }
        if (name.EndsWith("_wall_sign"))
        {
            var list = new List<RawElem> { MakeBox(0, 4.5f, 14.5f, 16, 12.5f, 16, mainTex) };
            return list.Select(e => TransformElement(e, 0, yRot)).ToList();
        }
        if (name.EndsWith("_sign") && !name.EndsWith("_hanging_sign"))
        {
            float ang = 0f;
            if (props.TryGetValue("rotation", out var rv) && int.TryParse(rv, out int ri))
                ang = -(ri % 16) * (MathF.PI * 2f / 16f);
            float[]? rot = MathF.Abs(ang) > 1e-4f ? new[] { 0.5f, 0.5f, 0.5f, 1f, ang } : null;
            return new List<RawElem>
            {
                MakeBox(7, 0, 7, 9, 9, 9, mainTex, rot),
                MakeBox(0, 9, 7.2f, 16, 16, 8.8f, mainTex, rot),
            };
        }
        if (name.EndsWith("_wall_banner"))
        {
            var wood = OrTex("minecraft:block/oak_planks", mainTex);
            var list = new List<RawElem>
            {
                MakeBox(1, 13.5f, 14.2f, 15, 15.5f, 16, wood),
                MakeBox(1.5f, 0.5f, 14.6f, 14.5f, 14, 15.6f, mainTex),
            };
            return list.Select(e => TransformElement(e, 0, yRot)).ToList();
        }
        if (name.EndsWith("_banner"))
        {
            var wood = OrTex("minecraft:block/oak_planks", mainTex);
            float ang = 0f;
            if (props.TryGetValue("rotation", out var rv) && int.TryParse(rv, out int ri))
                ang = -(ri % 16) * (MathF.PI * 2f / 16f);
            float[]? rot = MathF.Abs(ang) > 1e-4f ? new[] { 0.5f, 0.5f, 0.5f, 1f, ang } : null;
            return new List<RawElem>
            {
                MakeBox(7, 0, 7, 9, 16, 9, wood, rot),
                MakeBox(1, 14, 7.2f, 15, 16, 8.8f, wood, rot),
                MakeBox(1.5f, 1.5f, 8.5f, 14.5f, 14.5f, 9.5f, mainTex, rot),
            };
        }
        return null;
    }

    private static T?[] RotateY<T>(T?[] f, int yRot) => yRot switch
    {
        90 => new[] { f[5], f[4], f[2], f[3], f[0], f[1] },
        180 => new[] { f[1], f[0], f[2], f[3], f[5], f[4] },
        270 => new[] { f[4], f[5], f[2], f[3], f[1], f[0] },
        _ => f,
    };

    private static int AlphaModeOf(string name)
    {
        if (name == "water" || name == "ice" || name.EndsWith("stained_glass") || name.EndsWith("stained_glass_pane") || name == "slime_block" || name == "honey_block" || name == "nether_portal")
            return 2;
        if (name == "glass" || name == "glass_pane" || name.EndsWith("_leaves") || name.EndsWith("_door") || name.EndsWith("_trapdoor")
            || name.EndsWith("_bars") || name == "ladder" || name == "vine" || name == "lily_pad" || name == "cobweb")
            return 1;
        return 0;
    }

    private static int[] TintOf(string name, int faceIndex)
    {
        if (name == "grass_block") return faceIndex == 2 ? GRASS_TINT : WHITE;
        if (name == "spruce_leaves") return SPRUCE_LEAVES_TINT;
        if (name == "birch_leaves") return BIRCH_LEAVES_TINT;
        if (name.EndsWith("_leaves") && name != "cherry_leaves" && name != "azalea_leaves" && name != "flowering_azalea_leaves")
            return OAK_LEAVES_TINT;
        if (name == "short_grass" || name == "tall_grass" || name == "grass" || name == "fern" || name == "large_fern"
            || name == "vine" || name == "lily_pad" || name == "sugar_cane" || name == "bush" || name == "leaf_litter"
            || name == "bamboo_sapling" || name == "potted_fern")
            return GRASS_TINT;
        if (name == "water" || name == "water_cauldron") return WATER_TINT;
        return WHITE;
    }

    public void Dispose() => Clear();
}
