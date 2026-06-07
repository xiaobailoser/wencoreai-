using System.Text.Json;

record ScanRequest(string Command, string RootPath, int MaxFiles = 250000, int MaxDepth = 32);
record FileNode(string Path, string ParentPath, string Name, string Kind, long Size, string? Modified);

static class Program
{
    static readonly JsonSerializerOptions JsonOptions = new(JsonSerializerDefaults.Web);
    static readonly List<FileNode> Batch = new(500);
    static int _fileCount;
    static int _inaccessibleCount;
    static bool _truncated;
    static long _totalSize;
    static int _maxFiles;
    static int _maxDepth;
    static long _lastProgressTicks;

    static int Main()
    {
        try
        {
            var line = Console.ReadLine();
            var request = JsonSerializer.Deserialize<ScanRequest>(line ?? "", JsonOptions)
                ?? throw new InvalidOperationException("Invalid request");
            if (!string.Equals(request.Command, "scan", StringComparison.Ordinal))
                throw new InvalidOperationException("Command is not allowlisted");
            var root = Path.GetFullPath(request.RootPath);
            if (!Directory.Exists(root)) throw new DirectoryNotFoundException(root);
            _maxFiles = Math.Clamp(request.MaxFiles, 1, 2_000_000);
            _maxDepth = Math.Clamp(request.MaxDepth, 1, 128);
            Write(new { type = "start", rootPath = root });
            Walk(root, 0);
            Flush();
            Write(new
            {
                type = "done",
                rootPath = root,
                fileCount = _fileCount,
                totalSize = _totalSize,
                inaccessibleCount = _inaccessibleCount,
                truncated = _truncated
            });
            return 0;
        }
        catch (Exception error)
        {
            Write(new { type = "error", error = error.Message });
            return 1;
        }
    }

    static long Walk(string directory, int depth)
    {
        if (_fileCount >= _maxFiles)
        {
            _truncated = true;
            return 0;
        }
        long directorySize = 0;
        IEnumerable<string> entries;
        try
        {
            entries = Directory.EnumerateFileSystemEntries(directory);
        }
        catch
        {
            _inaccessibleCount++;
            return 0;
        }

        foreach (var entry in entries)
        {
            if (_fileCount >= _maxFiles)
            {
                _truncated = true;
                break;
            }
            try
            {
                var attributes = File.GetAttributes(entry);
                if ((attributes & FileAttributes.ReparsePoint) != 0) continue;
                if ((attributes & FileAttributes.Directory) != 0)
                {
                    var size = depth < _maxDepth ? Walk(entry, depth + 1) : 0;
                    directorySize += size;
                    AddNode(new FileNode(entry, directory, Path.GetFileName(entry), "directory", size, null));
                }
                else
                {
                    var info = new FileInfo(entry);
                    _fileCount++;
                    _totalSize += info.Length;
                    directorySize += info.Length;
                    AddNode(new FileNode(entry, directory, info.Name, "file", info.Length, info.LastWriteTimeUtc.ToString("O")));
                    Report(entry);
                }
            }
            catch
            {
                _inaccessibleCount++;
            }
        }
        return directorySize;
    }

    static void AddNode(FileNode node)
    {
        Batch.Add(node);
        if (Batch.Count >= 500) Flush();
    }

    static void Flush()
    {
        if (Batch.Count == 0) return;
        Write(new { type = "node_batch", nodes = Batch });
        Batch.Clear();
    }

    static void Report(string currentPath)
    {
        var now = Environment.TickCount64;
        if (now - _lastProgressTicks < 200) return;
        _lastProgressTicks = now;
        Write(new { type = "progress", currentPath, fileCount = _fileCount, totalSize = _totalSize, inaccessibleCount = _inaccessibleCount });
    }

    static void Write(object payload)
    {
        Console.WriteLine(JsonSerializer.Serialize(payload, JsonOptions));
        Console.Out.Flush();
    }
}
