function classifyIntent(question) {
  const text = String(question || "").toLowerCase();
  if (/天气|weather|翻译|写作|代码|历史|新闻|菜谱/.test(text) && !/电脑|磁盘|文件|存储|cpu|gpu|内存/.test(text)) return "general";
  if (/磁盘|硬盘|存储|空间|c盘|d盘|文件|目录|清理|删除|大文件|重复/.test(text)) return "storage";
  if (/软件|应用|卸载|程序/.test(text)) return "software";
  if (/启动|开机|自启/.test(text)) return "startup";
  if (/游戏|steam|epic|wegame/.test(text)) return "games";
  if (/温度|健康|smart|电池|性能|cpu|gpu|内存|配置|升级/.test(text)) return "system";
  return "general";
}

function shouldAttachPcContext(intent) {
  return intent !== "general";
}

module.exports = { classifyIntent, shouldAttachPcContext };
