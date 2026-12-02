---
name: hamsterbase-library
description: 使用 HamsterBase CLI 配置用户指定的文件夹资料库、同步 S3 目录或单篇网页、离线搜索和编辑网页，以及导入或导出快照。
---

# HamsterBase 文件夹资料库

使用 `hamsterbase --library "$library" <命令>` 访问用户指定的资料库文件夹。`-l` 是 `--library` 的简写，设置 `HAMSTERBASE_LIBRARY` 后可省略该选项。纯数字目录名带前导零时使用路径形式，例如 `--library ./001`。在源码仓库根目录可用 `pnpm --silent cli` 运行相同命令。

## 在空文件夹配置 S3

运行 `hamsterbase --library "$library" setup`，保持进程运行。将启动时标准错误给出的本机地址和本次配置口令交给用户。用户在同一台机器的浏览器里填写 S3 凭据，新建时备份页面显示的 12 词短语，恢复时输入原库的短语。S3 密钥和恢复短语由用户直接填入本机页面。成功后服务自动关闭，标准输出返回目标目录和 `created` 或 `restored`。口令 15 分钟有效，可用 Ctrl+C 取消。

## 命令

下表列出资料库选项之后的完整命令。`$id` 取自 `list` 或 `search` 结果中的 `id`。重名网页可按网址区分。

| 命令                                   | 用途                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------- |
| `setup`                                | 打开临时本机配置服务，在空文件夹新建或恢复 S3 资料库。                           |
| `sync full`                            | 上传本地修改，刷新目录和视图，合并本地已有网页的变化。仅在云端的网页保留摘要。   |
| `sync --id "$id"`                      | 双向同步指定网页，补齐这篇网页的快照，完成后可以离线阅读。                       |
| `import "$file" [更多文件...]`         | 导入 HTML、MHTML 或 WebArchive 快照，每个文件返回一项结果。                      |
| `list`                                 | 按资料库排序列出网页。`downloaded` 为真表示网页已出现在文件夹的本地目录中。      |
| `list --view "$viewId"`                | 按内置视图 `all`、`unread`、`favorites` 或智能视图 ID 筛选，包含每篇的下载状态。 |
| `search "关键词"`                      | 按标题、标签、域名和网址搜索。多个关键词用空格隔开，放在同一个参数中。           |
| `show "$id"`                           | 读取网页元数据、标签、批注和阅读进度。                                           |
| `read "$id"`                           | 读取 HTML、MHTML 或 WebArchive 快照的正文，结果在 `text` 字段。                  |
| `export "$id" "$output"`               | 将原始快照写到新文件，返回路径、媒体类型和字节数。目标文件已存在时会报错。       |
| `set "$id" title "新标题"`             | 修改标题，标题至少包含一个非空白字符。                                           |
| `set "$id" url "https://example.org/"` | 修改原网址，传入 `""` 可清空。                                                   |
| `set "$id" read true`                  | 标为已读，使用 `false` 标为未读。                                                |
| `set "$id" favorite true`              | 加入收藏，使用 `false` 取消收藏。                                                |
| `tag "$id" add "标签"`                 | 添加一个标签。                                                                   |
| `tag "$id" remove "标签"`              | 移除一个标签。                                                                   |

批量导入示例为 `hamsterbase --library "$library" import ./inbox/*.mhtml`。JSON 数组按参数顺序返回，每项含 `path` 和 `status`。新建（`imported`）、内容重复（`duplicate`）和恢复已删除网页（`restored`）都返回网页 `id`。恢复保留原有编辑。单个文件失败时返回 `error` 状态和原因，其余文件继续处理，命令最终以非零状态退出。

CLI 直接向指定的本地资料库导入，不检查账户或网页数量额度。

运行 `hamsterbase --help`（或 `-h`）查看命令列表，运行 `hamsterbase <命令> --help` 查看该命令的参数。资料库命令把 JSON 写到标准输出，失败信息写到标准错误，退出码为非零。`set` 和 `tag` 返回保存后的网页信息。

恢复资料库后，先运行 `sync full`，再用 `list` 查看云端目录。读取、编辑或导出仅有摘要的网页时，用 `sync --id "$id"` 下载对应记录和正文。`read` 和 `export` 默认离线读取，缺正文时会返回可直接运行的单篇同步命令。

`list`、`search` 和 `import` 使用文件夹目录及 CLI 上次同步缓存的云端摘要。导入命中已有快照会返回原网页 ID。如果 `read` 或 `export` 提示快照缺失，可用 `sync --id "$id"` 补齐文件。

多个读取命令可以并行运行。`set` 或 `tag` 成功返回后，`show` 读取本地网页记录中的最新值。列表和搜索使用目录摘要，两端交替编辑后可能短暂显示旧值。普通编辑只写本地，需要上传时可运行 CLI 同步命令，也可使用桌面端同步。
