using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace McBuildPreview;

/// <summary>
/// 宿主窗口：只负责本地文件读取（大小/编码检查）、文件变更监视，
/// 以及承载嵌入在 exe 内的界面。图纸格式校验在界面端 loader.js 中统一完成。
/// </summary>
internal sealed class MainForm : Form
{
    private const string AppTitle = "MC 建筑预览器";
    private const string Origin = "https://mcbp.local/";      // 虚拟地址，仅在进程内拦截，不会访问网络
    private const long MaxFileBytes = 32L * 1024 * 1024;       // 与 docs/FORMAT.md 中的限制一致
    private static readonly Color Bg = Color.FromArgb(0x16, 0x17, 0x1B);

    private readonly WebView2 _web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Bg };
    private readonly System.Windows.Forms.Timer _reloadTimer = new() { Interval = 300 };
    private readonly PackManager _packs = new();
    private readonly string _packConfigPath = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "McBuildPreview", "packs.json");
    private readonly string _libraryDir;
    private readonly string? _startupFile;
    private FileSystemWatcher? _watcher;
    private string? _currentPath;
    private int _retries;
    private byte[]? _atlasPng;
    private int _atlasVer;
    private byte[]? _modelBin;
    private int _modelVer;

    public MainForm(string? startupFile)
    {
        _startupFile = startupFile;
        _libraryDir = InitLibraryDir();
        Text = AppTitle;
        BackColor = Bg;
        ClientSize = new Size(1280, 800);
        MinimumSize = new Size(820, 560);
        StartPosition = FormStartPosition.CenterScreen;
        Controls.Add(_web);

        _reloadTimer.Tick += (_, _) =>
        {
            _reloadTimer.Stop();
            if (_currentPath != null) LoadFile(_currentPath, keepView: true, auto: true);
        };
        Shown += async (_, _) => await InitWebAsync();
    }

    // ---------- 窗口外观：深色标题栏 ----------
    [DllImport("dwmapi.dll")]
    private static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int on = 1;
        _ = DwmSetWindowAttribute(Handle, 20 /* DWMWA_USE_IMMERSIVE_DARK_MODE */, ref on, sizeof(int));
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        _watcher?.Dispose();
        _reloadTimer.Dispose();
        _packs.Dispose();
        base.OnFormClosed(e);
    }

    // ---------- WebView2 初始化 ----------
    private async Task InitWebAsync()
    {
        try
        {
            string dataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "McBuildPreview", "WebView2");
            var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
            await _web.EnsureCoreWebView2Async(env);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this,
                "无法初始化 WebView2 运行时。\n请安装 Microsoft Edge WebView2 Runtime 后重试。\n\n" + ex.Message,
                AppTitle, MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
            return;
        }

        var core = _web.CoreWebView2;
        var s = core.Settings;
        s.AreDefaultContextMenusEnabled = false;
#if DEBUG
        s.AreDevToolsEnabled = true;
#else
        s.AreDevToolsEnabled = false;
#endif
        s.IsStatusBarEnabled = false;
        s.AreBrowserAcceleratorKeysEnabled = false;
        s.IsZoomControlEnabled = false;
        s.IsGeneralAutofillEnabled = false;
        s.IsPasswordAutosaveEnabled = false;

        core.AddWebResourceRequestedFilter(Origin + "*", CoreWebView2WebResourceContext.All);
        core.WebResourceRequested += OnWebResource;
        core.WebMessageReceived += OnWebMessage;
        core.NewWindowRequested += (_, e) => e.Handled = true;
        core.NavigationStarting += (_, e) =>
        {
            if (!e.Uri.StartsWith(Origin, StringComparison.OrdinalIgnoreCase)) e.Cancel = true;
        };
        core.Navigate(Origin + "index.html");
    }

    /// <summary>从 exe 内嵌资源提供界面文件，或返回动态生成的材质图集。</summary>
    private void OnWebResource(object? sender, CoreWebView2WebResourceRequestedEventArgs e)
    {
        string path = new Uri(e.Request.Uri).AbsolutePath.TrimStart('/');
        if (path.Length == 0) path = "index.html";
        var env = _web.CoreWebView2.Environment;
        if (path.Equals("atlas.png", StringComparison.OrdinalIgnoreCase))
        {
            if (_atlasPng == null)
            {
                e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
                return;
            }
            var ms = new MemoryStream(_atlasPng, writable: false);
            e.Response = env.CreateWebResourceResponse(ms, 200, "OK", "Content-Type: image/png\r\nCache-Control: no-store");
            return;
        }
        if (path.Equals("model.bin", StringComparison.OrdinalIgnoreCase))
        {
            if (_modelBin == null)
            {
                e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
                return;
            }
            var ms = new MemoryStream(_modelBin, writable: false);
            e.Response = env.CreateWebResourceResponse(ms, 200, "OK", "Content-Type: application/octet-stream\r\nCache-Control: no-store");
            return;
        }
        Stream? stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("web/" + path);
        if (stream == null)
        {
            e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "");
            return;
        }
        string mime = Path.GetExtension(path).ToLowerInvariant() switch
        {
            ".html" => "text/html; charset=utf-8",
            ".js" => "text/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".svg" => "image/svg+xml",
            _ => "application/octet-stream",
        };
        e.Response = env.CreateWebResourceResponse(stream, 200, "OK", $"Content-Type: {mime}\r\nCache-Control: no-store");
    }

    // ---------- 界面 → 宿主 消息 ----------
    private void OnWebMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        JsonDocument doc;
        string type;
        try
        {
            doc = JsonDocument.Parse(e.WebMessageAsJson);
            type = doc.RootElement.GetProperty("type").GetString() ?? "";
        }
        catch
        {
            return;
        }

        using (doc)
        {
            var root = doc.RootElement;
            switch (type)
            {
                case "ready":
                    LoadSavedPacks();
                    SendPacks();
                    SendLibrary();
                    if (!string.IsNullOrWhiteSpace(_startupFile)) LoadFile(_startupFile);
                    else
                    {
                        string defBuild = Path.Combine(_libraryDir, "中世纪田野小屋.litematic");
                        if (File.Exists(defBuild)) LoadFile(defBuild);
                    }
                    break;
                case "open":
                    BeginInvoke(ShowOpenDialog);
                    break;
                case "reload":
                    if (_currentPath != null) LoadFile(_currentPath, keepView: true);
                    break;
                case "drop":
                    var objs = e.AdditionalObjects;
                    if (objs != null && objs.Count > 0 && objs[0] is CoreWebView2File f)
                    {
                        if (IsPackPath(f.Path)) AddPackPath(f.Path);
                        else LoadFile(f.Path);
                    }
                    break;
                case "library_open":
                    if (root.TryGetProperty("path", out var lp) && lp.GetString() is string lps) LoadFile(lps);
                    break;
                case "library_import":
                    BeginInvoke(ShowImportLibraryDialog);
                    break;
                case "library_save_current":
                    SaveCurrentToLibrary();
                    break;
                case "library_open_dir":
                    try { System.Diagnostics.Process.Start("explorer.exe", _libraryDir); } catch { }
                    break;
                case "packs_add_file":
                    BeginInvoke(ShowAddPackFileDialog);
                    break;
                case "packs_add_dir":
                    BeginInvoke(ShowAddPackDirDialog);
                    break;
                case "packs_add_path":
                    if (root.TryGetProperty("path", out var ap) && ap.GetString() is string p) AddPackPath(p);
                    break;
                case "packs_remove":
                    if (root.TryGetProperty("path", out var rp) && rp.GetString() is string rps && _packs.Remove(rps))
                    { SavePacks(); SendPacks(changed: true); }
                    break;
                case "packs_move":
                    if (root.TryGetProperty("path", out var mp) && mp.GetString() is string mps && root.TryGetProperty("delta", out var md))
                    { if (_packs.Move(mps, md.GetInt32())) { SavePacks(); SendPacks(changed: true); } }
                    break;
                case "packs_clear":
                    _packs.Clear();
                    _atlasPng = null;
                    SavePacks();
                    SendPacks(changed: true);
                    break;
                case "packs_scan":
                    var found = PackManager.ScanLocalVanilla();
                    Send(new { type = "packs_scanned", items = found.Select(x => new { path = x.Path, name = x.Name, kind = x.Kind }) });
                    break;
                case "resolve_textures":
                    HandleResolveTextures(root);
                    break;
            }
        }
    }

    private static bool IsPackPath(string path) =>
        Directory.Exists(path)
        || path.EndsWith(".zip", StringComparison.OrdinalIgnoreCase)
        || path.EndsWith(".jar", StringComparison.OrdinalIgnoreCase);

    private void ShowAddPackFileDialog()
    {
        using var dlg = new OpenFileDialog
        {
            Title = "选择原版 .jar 或材质包 .zip",
            Filter = "Minecraft 材质包 / 原版客户端 (*.zip;*.jar)|*.zip;*.jar|所有文件 (*.*)|*.*",
            CheckFileExists = true,
            Multiselect = true,
        };
        if (dlg.ShowDialog(this) == DialogResult.OK)
        {
            foreach (string file in dlg.FileNames) AddPackPath(file, notifyEach: false);
            SendPacks(changed: true, toast: $"已加载 {dlg.FileNames.Length} 个材质包");
        }
    }

    private void ShowAddPackDirDialog()
    {
        using var dlg = new FolderBrowserDialog
        {
            Description = "选择解压后的材质包文件夹（包含 assets 目录）",
            UseDescriptionForTitle = true,
        };
        if (dlg.ShowDialog(this) == DialogResult.OK) AddPackPath(dlg.SelectedPath);
    }

    private void AddPackPath(string path, bool notifyEach = true)
    {
        try
        {
            var info = _packs.Add(path);
            SavePacks();
            if (notifyEach) SendPacks(changed: true, toast: $"已加载材质包：{info.Name}");
        }
        catch (Exception ex)
        {
            Send(new { type = "error", name = Path.GetFileName(path), message = "无法加载材质包：" + ex.Message });
        }
    }

    private void LoadSavedPacks()
    {
        try
        {
            if (File.Exists(_packConfigPath))
            {
                var paths = JsonSerializer.Deserialize<List<string>>(File.ReadAllText(_packConfigPath));
                if (paths != null)
                {
                    foreach (string p in paths)
                    {
                        if (File.Exists(p) || Directory.Exists(p))
                        {
                            try { _packs.Add(p, asBase: true); } catch { /* 忽略失效包 */ }
                        }
                    }
                    return;
                }
            }

            // 首次启动且未配置材质包时，自动发现程序同级或上级 packs/ 中的原版材质包
            string exeDir = AppContext.BaseDirectory;
            foreach (string dir in new[] { Path.Combine(exeDir, "packs"), Path.Combine(exeDir, "..", "packs") })
            {
                if (!Directory.Exists(dir)) continue;
                string? def = Directory.EnumerateFiles(dir, "vanilla-*.zip")
                    .OrderByDescending(Path.GetFileName, StringComparer.OrdinalIgnoreCase)
                    .FirstOrDefault();
                if (def != null) { _packs.Add(def, asBase: true); return; }
            }
        }
        catch { /* 忽略损坏配置 */ }
    }

    private void SavePacks()
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(_packConfigPath)!);
            File.WriteAllText(_packConfigPath, JsonSerializer.Serialize(_packs.GetPaths()));
        }
        catch { /* 忽略写入失败 */ }
    }

    private void SendPacks(bool changed = false, string? toast = null)
    {
        Send(new
        {
            type = "packs",
            changed,
            toast,
            items = _packs.List().Select(x => new { path = x.Path, name = x.Name, kind = x.Kind })
        });
    }

    private void HandleResolveTextures(JsonElement root)
    {
        if (!root.TryGetProperty("blocks", out var arr) || arr.ValueKind != JsonValueKind.Array)
        {
            _atlasPng = null;
            Send(new { type = "atlas", url = (string?)null });
            return;
        }
        var queries = new List<PackManager.BlockQuery>();
        foreach (var el in arr.EnumerateArray())
        {
            string id = el.TryGetProperty("id", out var idEl) ? idEl.GetString() ?? "" : "";
            string name = el.TryGetProperty("name", out var nEl) ? nEl.GetString() ?? "" : "";
            var props = new Dictionary<string, string>(StringComparer.Ordinal);
            if (el.TryGetProperty("props", out var pEl) && pEl.ValueKind == JsonValueKind.Object)
            {
                foreach (var kv in pEl.EnumerateObject())
                    if (kv.Value.ValueKind == JsonValueKind.String) props[kv.Name] = kv.Value.GetString()!;
            }
            if (!string.IsNullOrEmpty(id)) queries.Add(new PackManager.BlockQuery(id, name, props));
        }

        var atlas = _packs.BuildAtlas(queries);
        if (atlas == null)
        {
            _atlasPng = null;
            Send(new { type = "atlas", url = (string?)null, matched = 0, total = queries.Count });
            return;
        }
        _atlasPng = atlas.PngBytes;
        _atlasVer++;
        Send(new
        {
            type = "atlas",
            url = $"atlas.png?v={_atlasVer}",
            tileSize = atlas.TileSize,
            matched = atlas.MatchedCount,
            total = atlas.TotalCount,
            faces = atlas.Faces,
            elements = atlas.Elements,
        });
    }

    // ---------- 建筑库 ----------
    private static string InitLibraryDir()
    {
        string exeDir = AppContext.BaseDirectory;
        string parentLib = Path.GetFullPath(Path.Combine(exeDir, "..", "library"));
        string localLib = Path.Combine(exeDir, "library");
        string dir = Directory.Exists(parentLib) ? parentLib : localLib;
        Directory.CreateDirectory(dir);

        // 若库内没有任何建筑，自动释放内置的默认建筑
        bool hasAny = Directory.EnumerateFiles(dir, "*.litematic").Any()
                   || Directory.EnumerateFiles(dir, "*.json").Any()
                   || Directory.EnumerateFiles(dir, "*.mcbp").Any();
        if (!hasAny)
        {
            const string defName = "中世纪田野小屋.litematic";
            using var res = Assembly.GetExecutingAssembly().GetManifestResourceStream("default/" + defName);
            if (res != null)
            {
                using var fs = File.Create(Path.Combine(dir, defName));
                res.CopyTo(fs);
            }
        }
        return dir;
    }

    private static bool IsSchematicPath(string path) =>
        path.EndsWith(".litematic", StringComparison.OrdinalIgnoreCase)
        || path.EndsWith(".schem", StringComparison.OrdinalIgnoreCase);

    private void SendLibrary(string? toast = null)
    {
        var exts = new HashSet<string>(StringComparer.OrdinalIgnoreCase) { ".litematic", ".schem", ".json", ".mcbp" };
        var items = Directory.EnumerateFiles(_libraryDir)
            .Where(f => exts.Contains(Path.GetExtension(f)))
            .Select(f => new FileInfo(f))
            .OrderByDescending(fi => fi.LastWriteTimeUtc)
            .Select(fi => new
            {
                name = fi.Name,
                path = fi.FullName,
                kb = Math.Round(fi.Length / 1024.0, 1),
                ext = fi.Extension.TrimStart('.').ToLowerInvariant(),
            })
            .ToList();
        Send(new { type = "library", dir = _libraryDir, current = _currentPath, toast, items });
    }

    private void ShowImportLibraryDialog()
    {
        using var dlg = new OpenFileDialog
        {
            Title = "导入建筑到应用内建筑库",
            Filter = "MC 投影文件 (*.litematic;*.schem)|*.litematic;*.schem|MC 建筑图纸 (*.mcbp.json;*.mcbp;*.json)|*.mcbp.json;*.mcbp;*.json|所有文件 (*.*)|*.*",
            CheckFileExists = true,
            Multiselect = true,
        };
        if (dlg.ShowDialog(this) != DialogResult.OK) return;
        string? lastCopied = null;
        int added = 0;
        foreach (string src in dlg.FileNames)
        {
            try
            {
                string dst = Path.Combine(_libraryDir, Path.GetFileName(src));
                if (!string.Equals(Path.GetFullPath(src), Path.GetFullPath(dst), StringComparison.OrdinalIgnoreCase))
                    File.Copy(src, dst, overwrite: true);
                lastCopied = dst;
                added++;
            }
            catch { }
        }
        SendLibrary(added > 0 ? $"已导入 {added} 份建筑到建筑库" : null);
        if (lastCopied != null) LoadFile(lastCopied);
    }

    private void SaveCurrentToLibrary()
    {
        if (string.IsNullOrEmpty(_currentPath) || !File.Exists(_currentPath)) return;
        string dst = Path.Combine(_libraryDir, Path.GetFileName(_currentPath));
        if (string.Equals(Path.GetFullPath(_currentPath), Path.GetFullPath(dst), StringComparison.OrdinalIgnoreCase))
        {
            SendLibrary("当前建筑已在建筑库中");
            return;
        }
        try
        {
            File.Copy(_currentPath, dst, overwrite: true);
            _currentPath = dst;
            Watch(dst);
            SendLibrary($"已存入建筑库：{Path.GetFileName(dst)}");
        }
        catch (Exception ex)
        {
            Send(new { type = "error", name = Path.GetFileName(_currentPath), message = "存入建筑库失败：" + ex.Message });
        }
    }

    private void ShowOpenDialog()
    {
        using var dlg = new OpenFileDialog
        {
            Title = "打开建筑图纸",
            Filter = "MC 投影文件 (*.litematic;*.schem)|*.litematic;*.schem|MC 建筑图纸 (*.mcbp.json;*.mcbp;*.json)|*.mcbp.json;*.mcbp;*.json|所有文件 (*.*)|*.*",
            CheckFileExists = true,
        };
        if (_currentPath != null) dlg.InitialDirectory = Path.GetDirectoryName(_currentPath);
        if (dlg.ShowDialog(this) == DialogResult.OK) LoadFile(dlg.FileName);
    }

    // ---------- 文件读取（支持 .litematic 与 .mcbp.json） ----------
    private void LoadFile(string path, bool keepView = false, bool auto = false)
    {
        string name = Path.GetFileName(path);
        try
        {
            path = Path.GetFullPath(path);
            var fi = new FileInfo(path);
            if (!fi.Exists) throw new FileNotFoundException("文件不存在：" + path);
            if (fi.Length > MaxFileBytes)
                throw new InvalidDataException($"文件过大（{fi.Length / 1048576.0:F1} MB），上限为 32 MB。");

            if (IsSchematicPath(path))
            {
                var parsed = LitematicLoader.Load(path);
                _modelBin = parsed.GridBytes;
                _modelVer++;
                _retries = 0;
                _currentPath = path;
                Watch(path);
                Text = $"{name} - {AppTitle}";
                bool inLib = string.Equals(Path.GetDirectoryName(path), _libraryDir, StringComparison.OrdinalIgnoreCase);
                Send(new
                {
                    type = "load_bin",
                    name,
                    path,
                    inLib,
                    url = $"model.bin?v={_modelVer}",
                    keepView,
                    auto,
                    meta = new
                    {
                        name = parsed.Name,
                        description = parsed.Description,
                        author = parsed.Author,
                        W = parsed.W,
                        H = parsed.H,
                        D = parsed.D,
                        offset = parsed.Offset,
                        count = parsed.Count,
                        palette = parsed.Palette,
                        parts = parsed.Parts.Select(p => new
                        {
                            id = p.Id, name = p.Name, note = p.Note, color = p.Color,
                            boxes = p.Boxes, bounds = p.Bounds, count = p.Count
                        }),
                    }
                });
                return;
            }

            string text;
            using (var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            using (var sr = new StreamReader(fs, new UTF8Encoding(false, throwOnInvalidBytes: true), detectEncodingFromByteOrderMarks: true))
            {
                text = sr.ReadToEnd();
            }

            _retries = 0;
            _currentPath = path;
            Watch(path);
            Text = $"{name} - {AppTitle}";
            bool inLibrary = string.Equals(Path.GetDirectoryName(path), _libraryDir, StringComparison.OrdinalIgnoreCase);
            Send(new { type = "load", name, path, inLib = inLibrary, text, keepView, auto });
        }
        catch (DecoderFallbackException)
        {
            Send(new { type = "error", name, message = "文件不是有效的 UTF-8 文本，请以 UTF-8 编码保存。" });
        }
        catch (IOException) when (auto && _retries < 5)
        {
            // AI / 编辑器正在写入，稍后重试
            _retries++;
            _reloadTimer.Start();
        }
        catch (Exception ex)
        {
            Send(new { type = "error", name, message = ex.Message });
        }
    }

    /// <summary>监视当前图纸，文件被 AI 或编辑器改写后自动重新加载。</summary>
    private void Watch(string path)
    {
        string dir = Path.GetDirectoryName(path)!;
        string file = Path.GetFileName(path);
        if (_watcher != null && _watcher.Path == dir && _watcher.Filter == file) return;

        _watcher?.Dispose();
        _watcher = new FileSystemWatcher(dir, file)
        {
            NotifyFilter = NotifyFilters.LastWrite | NotifyFilters.Size | NotifyFilters.FileName,
            SynchronizingObject = this,
        };
        void Bump() { _reloadTimer.Stop(); _reloadTimer.Start(); }
        _watcher.Changed += (_, _) => Bump();
        _watcher.Created += (_, _) => Bump();
        _watcher.Renamed += (_, e) =>
        {
            if (string.Equals(e.FullPath, _currentPath, StringComparison.OrdinalIgnoreCase)) Bump();
        };
        _watcher.EnableRaisingEvents = true;
    }

    private void Send(object payload)
    {
        _web.CoreWebView2?.PostWebMessageAsJson(JsonSerializer.Serialize(payload));
    }
}
