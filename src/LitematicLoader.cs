using System.IO.Compression;
using System.Numerics;
using System.Text;

namespace McBuildPreview;

/// <summary>
/// 轻量级 NBT 与 Litematica (.litematic) 解析器：零外部依赖，直接输出紧凑体素网格。
/// </summary>
internal static class LitematicLoader
{
    public const int MaxAxis = 256;
    public const int MaxBlocks = 2_000_000;

    private static readonly HashSet<string> AirIds = new(StringComparer.Ordinal)
    {
        "minecraft:air", "minecraft:cave_air", "minecraft:void_air"
    };

    private static readonly string[] PartColors =
        { "#7cc46b", "#5aa9e6", "#f0b45a", "#e86f6f", "#b48ce8", "#4fd1c5", "#e8a0c8", "#c8c86a" };

    public sealed record ParsedPart(string Id, string Name, string Note, string Color, int[][] Boxes, int[] Bounds, int Count);

    public sealed record ParsedModel(
        string Name,
        string Description,
        string Author,
        int W,
        int H,
        int D,
        int[] Offset,
        int Count,
        string[] Palette,       // 1-based 下标对应的值放在 Palette[i-1]，格式如 minecraft:oak_stairs[facing=north]
        ParsedPart[] Parts,
        byte[] GridBytes);      // 小端 Uint16Array，长度 W*H*D*2，索引 = x + W*(z + D*y)

    public static ParsedModel Load(string path)
    {
        if (path.EndsWith(".schem", StringComparison.OrdinalIgnoreCase))
            return LoadSpongeSchem(path);
        return LoadLitematic(path);
    }

    private static ParsedModel LoadSpongeSchem(string path)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var root = ReadNbtRoot(fs);
        // Sponge Schematic v3 将数据放在 Schematic 子节点下，v2 直接在根节点
        if (root.GetValueOrDefault("Schematic") is Dictionary<string, object?> v3) root = v3;

        int W = ReadShortOrInt(root.GetValueOrDefault("Width"));
        int H = ReadShortOrInt(root.GetValueOrDefault("Height"));
        int D = ReadShortOrInt(root.GetValueOrDefault("Length"));
        if (W <= 0 || H <= 0 || D <= 0) throw new InvalidDataException("无效的 .schem 尺寸。");
        if (W > MaxAxis || H > MaxAxis || D > MaxAxis)
            throw new InvalidDataException($"建筑尺寸 X{W} × Y{H} × Z{D} 超出上限（单轴最多 {MaxAxis} 格）。");

        var blocksNode = root.GetValueOrDefault("Blocks") as Dictionary<string, object?>;
        var palDict = (blocksNode?.GetValueOrDefault("Palette") ?? root.GetValueOrDefault("Palette")) as Dictionary<string, object?>;
        var dataBytes = (blocksNode?.GetValueOrDefault("Data") ?? root.GetValueOrDefault("BlockData")) as byte[];
        if (palDict == null || dataBytes == null)
            throw new InvalidDataException("该 .schem 文件缺少 Palette 或 BlockData。");

        var globalPalette = new List<string>();
        var rawToGlobal = new Dictionary<int, ushort>();
        foreach (var (rawState, idxObj) in palDict)
        {
            int rawIdx = ReadShortOrInt(idxObj);
            int br = rawState.IndexOf('[');
            string id = br >= 0 ? rawState[..br] : rawState;
            if (AirIds.Contains(id)) continue;
            if (globalPalette.Count >= 65534) throw new InvalidDataException("方块状态种类过多。");
            globalPalette.Add(rawState);
            rawToGlobal[rawIdx] = (ushort)globalPalette.Count;
        }

        var grid = new ushort[W * H * D];
        int totalNonAir = 0;
        int pos = 0, cellIdx = 0, totalCells = W * H * D;
        while (pos < dataBytes.Length && cellIdx < totalCells)
        {
            int val = 0, shift = 0;
            while (pos < dataBytes.Length)
            {
                byte b = dataBytes[pos++];
                val |= (b & 0x7F) << shift;
                if ((b & 0x80) == 0) break;
                shift += 7;
            }
            if (rawToGlobal.TryGetValue(val, out ushort gVal))
            {
                grid[cellIdx] = gVal;
                totalNonAir++;
                if (totalNonAir > MaxBlocks)
                    throw new InvalidDataException($"非空气方块数量超过上限 {MaxBlocks:N0}。");
            }
            cellIdx++;
        }

        if (totalNonAir == 0) throw new InvalidDataException("该 .schem 文件中没有任何非空气方块。");
        byte[] bytes = new byte[grid.Length * 2];
        Buffer.BlockCopy(grid, 0, bytes, 0, bytes.Length);
        string title = Path.GetFileNameWithoutExtension(path);
        return new ParsedModel(title, "", "", W, H, D, new[] { 0, 0, 0 }, totalNonAir, globalPalette.ToArray(), Array.Empty<ParsedPart>(), bytes);
    }

    private static int ReadShortOrInt(object? o) => o switch
    {
        int i => i,
        short s => s,
        sbyte b => b,
        long l => (int)l,
        _ => 0,
    };

    private static ParsedModel LoadLitematic(string path)
    {
        using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        var root = ReadNbtRoot(fs);

        var meta = root.GetValueOrDefault("Metadata") as Dictionary<string, object?>;
        string baseName = Path.GetFileNameWithoutExtension(path);
        string title = (meta?.GetValueOrDefault("Name") as string)?.Trim() ?? "";
        if (string.IsNullOrEmpty(title) || title.Equals("Unnamed", StringComparison.OrdinalIgnoreCase)) title = baseName;
        string desc = (meta?.GetValueOrDefault("Description") as string)?.Trim() ?? "";
        string author = (meta?.GetValueOrDefault("Author") as string)?.Trim() ?? "";

        if (root.GetValueOrDefault("Regions") is not Dictionary<string, object?> regions || regions.Count == 0)
            throw new InvalidDataException("该 .litematic 文件中没有找到任何区域（Regions）。");

        // 1. 预扫所有区域，计算整体包围盒
        var regionList = new List<(string Name, int MinX, int MinY, int MinZ, int W, int H, int D, List<object?> Palette, long[] States)>();
        int gMinX = int.MaxValue, gMinY = int.MaxValue, gMinZ = int.MaxValue;
        int gMaxX = int.MinValue, gMaxY = int.MinValue, gMaxZ = int.MinValue;

        foreach (var (rName, rObj) in regions)
        {
            if (rObj is not Dictionary<string, object?> reg) continue;
            var pos = ReadVec3(reg.GetValueOrDefault("Position"));
            var size = ReadVec3(reg.GetValueOrDefault("Size"));
            int rw = Math.Abs(size.X), rh = Math.Abs(size.Y), rd = Math.Abs(size.Z);
            if (rw == 0 || rh == 0 || rd == 0) continue;

            int rx0 = size.X >= 0 ? pos.X : pos.X + size.X + 1;
            int ry0 = size.Y >= 0 ? pos.Y : pos.Y + size.Y + 1;
            int rz0 = size.Z >= 0 ? pos.Z : pos.Z + size.Z + 1;

            if (reg.GetValueOrDefault("BlockStatePalette") is not List<object?> pal || pal.Count == 0) continue;
            if (reg.GetValueOrDefault("BlockStates") is not long[] states) continue;

            gMinX = Math.Min(gMinX, rx0); gMaxX = Math.Max(gMaxX, rx0 + rw - 1);
            gMinY = Math.Min(gMinY, ry0); gMaxY = Math.Max(gMaxY, ry0 + rh - 1);
            gMinZ = Math.Min(gMinZ, rz0); gMaxZ = Math.Max(gMaxZ, rz0 + rd - 1);

            regionList.Add((rName, rx0, ry0, rz0, rw, rh, rd, pal, states));
        }

        if (regionList.Count == 0)
            throw new InvalidDataException("该 .litematic 文件中没有有效的方块数据。");

        int W = gMaxX - gMinX + 1;
        int H = gMaxY - gMinY + 1;
        int D = gMaxZ - gMinZ + 1;
        if (W > MaxAxis || H > MaxAxis || D > MaxAxis)
            throw new InvalidDataException($"建筑尺寸 X{W} × Y{H} × Z{D} 超出上限（单轴最多 {MaxAxis} 格）。");

        // 2. 解包位压缩的 BlockStates 到统一网格
        var globalPalette = new List<string>();
        var paletteMap = new Dictionary<string, ushort>(StringComparer.Ordinal);
        var grid = new ushort[W * H * D];
        int totalNonAir = 0;
        var parts = new List<ParsedPart>();

        foreach (var reg in regionList)
        {
            // 构建当前区域调色板 → 全局调色板映射（0 = 空气）
            var localToGlobal = new ushort[reg.Palette.Count];
            for (int i = 0; i < reg.Palette.Count; i++)
            {
                if (reg.Palette[i] is not Dictionary<string, object?> entry) continue;
                string id = (entry.GetValueOrDefault("Name") as string)?.Trim() ?? "";
                if (string.IsNullOrEmpty(id) || AirIds.Contains(id)) continue;

                string full = id;
                if (entry.GetValueOrDefault("Properties") is Dictionary<string, object?> props && props.Count > 0)
                {
                    var ps = props
                        .Where(kv => kv.Value is string)
                        .OrderBy(kv => kv.Key, StringComparer.Ordinal)
                        .Select(kv => $"{kv.Key}={kv.Value}");
                    string pstr = string.Join(",", ps);
                    if (pstr.Length > 0) full = $"{id}[{pstr}]";
                }

                if (!paletteMap.TryGetValue(full, out ushort gIdx))
                {
                    if (globalPalette.Count >= 65534)
                        throw new InvalidDataException("方块状态种类过多（超过 65534 种）。");
                    globalPalette.Add(full);
                    gIdx = (ushort)globalPalette.Count; // 1-based
                    paletteMap[full] = gIdx;
                }
                localToGlobal[i] = gIdx;
            }

            int bits = Math.Max(2, 32 - BitOperations.LeadingZeroCount((uint)Math.Max(1, reg.Palette.Count - 1)));
            ulong mask = (1UL << bits) - 1;
            int ox = reg.MinX - gMinX, oy = reg.MinY - gMinY, oz = reg.MinZ - gMinZ;
            int regCount = 0;

            for (int y = 0; y < reg.H; y++)
            {
                for (int z = 0; z < reg.D; z++)
                {
                    long rowBase = ((long)y * reg.D + z) * reg.W;
                    for (int x = 0; x < reg.W; x++)
                    {
                        long bitIdx = (rowBase + x) * bits;
                        int longIdx = (int)(bitIdx >> 6);
                        int bitOff = (int)(bitIdx & 63);
                        if (longIdx >= reg.States.Length) continue;

                        ulong val = (ulong)reg.States[longIdx] >> bitOff;
                        if (bitOff + bits > 64 && longIdx + 1 < reg.States.Length)
                            val |= (ulong)reg.States[longIdx + 1] << (64 - bitOff);

                        int pIdx = (int)(val & mask);
                        if ((uint)pIdx >= (uint)localToGlobal.Length) continue;
                        ushort gVal = localToGlobal[pIdx];
                        if (gVal == 0) continue;

                        int gx = ox + x, gy = oy + y, gz = oz + z;
                        int cell = gx + W * (gz + D * gy);
                        if (grid[cell] == 0) totalNonAir++;
                        grid[cell] = gVal;
                        regCount++;

                        if (totalNonAir > MaxBlocks)
                            throw new InvalidDataException($"非空气方块数量超过上限 {MaxBlocks:N0}。");
                    }
                }
            }

            if (regionList.Count > 1 && regCount > 0)
            {
                var box = new[] { ox, oy, oz, ox + reg.W - 1, oy + reg.H - 1, oz + reg.D - 1 };
                parts.Add(new ParsedPart(
                    reg.Name, reg.Name, "",
                    PartColors[parts.Count % PartColors.Length],
                    new[] { box }, box, regCount));
            }
        }

        if (totalNonAir == 0)
            throw new InvalidDataException("该 .litematic 文件中没有任何非空气方块。");

        // 将 ushort[] 直接拷贝为字节数组供前端 Uint16Array 读取
        byte[] bytes = new byte[grid.Length * 2];
        Buffer.BlockCopy(grid, 0, bytes, 0, bytes.Length);

        return new ParsedModel(
            title, desc, author, W, H, D,
            new[] { gMinX, gMinY, gMinZ },
            totalNonAir,
            globalPalette.ToArray(),
            parts.ToArray(),
            bytes);
    }

    private static (int X, int Y, int Z) ReadVec3(object? obj)
    {
        if (obj is not Dictionary<string, object?> d) return (0, 0, 0);
        int x = d.GetValueOrDefault("x") is int ix ? ix : 0;
        int y = d.GetValueOrDefault("y") is int iy ? iy : 0;
        int z = d.GetValueOrDefault("z") is int iz ? iz : 0;
        return (x, y, z);
    }

    // ---------- Big-Endian NBT 读取器 ----------
    private static Dictionary<string, object?> ReadNbtRoot(Stream raw)
    {
        // 检查 GZip 魔数 (1F 8B)
        int b0 = raw.ReadByte(), b1 = raw.ReadByte();
        raw.Position = 0;
        Stream s = (b0 == 0x1F && b1 == 0x8B) ? new GZipStream(raw, CompressionMode.Decompress, leaveOpen: true) : raw;
        using var ms = new MemoryStream();
        s.CopyTo(ms);
        if (!ReferenceEquals(s, raw)) s.Dispose();
        ms.Position = 0;

        var r = new NbtReader(ms);
        byte rootTag = r.ReadByte();
        if (rootTag != 10) throw new InvalidDataException("不是有效的 NBT 文件（根节点非 Compound）。");
        _ = r.ReadString(); // 根名称
        return r.ReadCompound();
    }

    private sealed class NbtReader
    {
        private readonly Stream _s;
        private readonly byte[] _buf = new byte[8];
        public NbtReader(Stream s) => _s = s;

        private void Fill(int n)
        {
            int off = 0;
            while (off < n)
            {
                int r = _s.Read(_buf, off, n - off);
                if (r <= 0) throw new EndOfStreamException("NBT 文件意外结束。");
                off += r;
            }
        }

        public byte ReadByte() { Fill(1); return _buf[0]; }
        public short ReadShort() { Fill(2); return (short)((_buf[0] << 8) | _buf[1]); }
        public int ReadInt() { Fill(4); return (_buf[0] << 24) | (_buf[1] << 16) | (_buf[2] << 8) | _buf[3]; }
        public long ReadLong()
        {
            Fill(8);
            uint hi = (uint)((_buf[0] << 24) | (_buf[1] << 16) | (_buf[2] << 8) | _buf[3]);
            uint lo = (uint)((_buf[4] << 24) | (_buf[5] << 16) | (_buf[6] << 8) | _buf[7]);
            return ((long)hi << 32) | lo;
        }
        public string ReadString()
        {
            int len = (ushort)ReadShort();
            if (len == 0) return "";
            byte[] b = new byte[len];
            int off = 0;
            while (off < len)
            {
                int r = _s.Read(b, off, len - off);
                if (r <= 0) throw new EndOfStreamException();
                off += r;
            }
            return Encoding.UTF8.GetString(b);
        }

        public Dictionary<string, object?> ReadCompound()
        {
            var dict = new Dictionary<string, object?>(StringComparer.Ordinal);
            while (true)
            {
                byte tag = ReadByte();
                if (tag == 0) return dict;
                string name = ReadString();
                dict[name] = ReadPayload(tag);
            }
        }

        private object? ReadPayload(byte tag) => tag switch
        {
            1 => (sbyte)ReadByte(),
            2 => ReadShort(),
            3 => ReadInt(),
            4 => ReadLong(),
            5 => BitConverter.Int32BitsToSingle(ReadInt()),
            6 => BitConverter.Int64BitsToDouble(ReadLong()),
            7 => ReadByteArray(),
            8 => ReadString(),
            9 => ReadList(),
            10 => ReadCompound(),
            11 => ReadIntArray(),
            12 => ReadLongArray(),
            _ => throw new InvalidDataException($"未知的 NBT 标签类型：{tag}"),
        };

        private byte[] ReadByteArray()
        {
            int len = ReadInt();
            byte[] b = new byte[len];
            int off = 0;
            while (off < len) { int r = _s.Read(b, off, len - off); if (r <= 0) throw new EndOfStreamException(); off += r; }
            return b;
        }

        private int[] ReadIntArray()
        {
            int len = ReadInt();
            int[] arr = new int[len];
            for (int i = 0; i < len; i++) arr[i] = ReadInt();
            return arr;
        }

        private long[] ReadLongArray()
        {
            int len = ReadInt();
            long[] arr = new long[len];
            for (int i = 0; i < len; i++) arr[i] = ReadLong();
            return arr;
        }

        private List<object?> ReadList()
        {
            byte elemTag = ReadByte();
            int len = ReadInt();
            var list = new List<object?>(Math.Max(0, len));
            for (int i = 0; i < len; i++) list.Add(ReadPayload(elemTag));
            return list;
        }
    }
}
