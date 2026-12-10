# 客户端本地全文搜索

HamsterBase 随包提供 SQLite FTS5 的 `simple 0` 分词器和结巴查询词典。首次输入正文关键词时才创建或打开当前资料库副本的 `search-v1.sqlite`。该文件在应用的本机副本目录内保存可重建的明文索引，不进入资料库的对象存储或 Synapse 同步。标题、网址和标签复用即时目录搜索；后台线程读取已经落地的快照、抽取文本，并用 `jieba_query` 查询，按 BM25 返回正文片段。

| 路径                                        | 内容及用途                                                                                                                      |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `desktop/darwin-*`                          | macOS arm64、x64 的 libsimple，由 Electron 自带的 SQLite 加载。每个架构的安装包只复制对应的动态库。                             |
| `desktop/win32-{ia32,x64,arm64}/simple.dll` | Windows x86、x64 和 ARM64。C++ 运行时静态链接，词典支持中文安装路径。                                                           |
| `desktop/linux-{x64,arm64}/libsimple.so`    | Linux x64 和 ARM64，目标为 glibc 2.28，C++ 运行时静态链接。                                                                     |
| `android/<ABI>`                             | 四种 Android ABI 的 JNI 动态库，静态包含 Simple、结巴、C++ 运行时和启用 FTS5 的 SQLite 3.54.1。Gradle 直接复制入包。            |
| `harmony/{arm64-v8a,x86_64}`                | 鸿蒙 ArkTS 通过 Node-API 在 TaskPool 中执行同一套 SQLite、Simple 和结巴查询。                                                   |
| `ios/{iphoneos,iphonesimulator}`            | 真机 arm64 以及 arm64、x86_64 模拟器的静态库，由 Xcode 链接系统 SQLite。                                                        |
| `search-data/`                              | 各宿主共用的 SQL 操作与五个 UTF-8 词典。移动桥只接收操作名和绑定参数。Android 在首次正文搜索时将词典从 APK 解包到应用私有目录。 |
| `licenses/`                                 | 随应用分发的第三方许可。Simple 采用其双授权中的 MIT 许可。                                                                      |

## 依赖来源与更新

Simple 固定为 `v0.7.1`（`4ed008934495fc55ff4bf6620bba58311988b23e`），cppjieba 固定为该版本声明的 `194c144d8b5ed1baf3190d07c5226e804454ab47`。拼音表随 Simple 源码提供；当前索引关闭拼音扩展。Android 的 SQLite 取自官方 amalgamation。 [Simple 发布页](https://github.com/wangfenjin/simple/releases/tag/v0.7.1) · [cppjieba 源码](https://github.com/yanyiwu/cppjieba/tree/194c144d8b5ed1baf3190d07c5226e804454ab47) · [SQLite 3.54.1 源码](https://sqlite.org/2026/sqlite-amalgamation-3540100.zip)

## 在 Mac 上更新预编译库

日常客户端打包直接复制目标平台和架构的文件。Electron 使用 Node 的 `process.platform` 和 `process.arch` 从 `desktop/<平台>-<架构>/` 加载扩展，并读取同一份 `search-data/dict/`。在 Mac 上组装其他平台的资源时，复制目标架构的目录，以及 `desktop-worker.cjs`、`search-data/` 和 `licenses/`。

以下命令从 `app/packages/local-search/` 运行。更新 Windows 和 Linux 预编译件需要 CMake、Mac 的命令行开发工具、Zig 0.14.1，以及上述固定版本的 Simple 和 cppjieba 源码。Zig 自带交叉编译所用的头文件和链接工具。 [Zig 0.14.1 下载](https://ziglang.org/download/#release-0.14.1)

```sh
python3 native/rebuild.py --platform windows linux \
  --simple /path/to/simple --jieba /path/to/cppjieba
```

鸿蒙可单独指定 `--platform harmony --harmony-native /path/to/sdk/default/openharmony/native`，并提供相同的 `--simple`、`--jieba` 和 `--sqlite`。

省略 `--platform` 会在同一台 Mac 上生成桌面、iOS 和 Android 的库。额外准备 Xcode、Android NDK 和 SQLite 源码。Zig 已在 PATH 中时可省略 `--zig`。

```sh
python3 native/rebuild.py --simple /path/to/simple --jieba /path/to/cppjieba \
  --zig /path/to/zig --sqlite /path/to/sqlite-amalgamation-3540100 \
  --ndk /path/to/ndk/26.0.10792818
```

构建完成后脚本更新所选平台的二进制、共用词典及 `SHA256SUMS`。在本目录运行 `shasum -a 256 -c SHA256SUMS` 即可检查预编译件和词典的完整性。升级分词行为或索引模式时，须更新索引文件版本并从本地快照重建。
