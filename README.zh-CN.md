<p align="center">
  <img src="public/codepaw.png" alt="" width="88">
</p>

<h1 align="center">CodePaw</h1>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

**CodePaw 是一款 Windows 桌面应用，把 Codex 多会话、项目待办和定时任务放在同一个窗口里。** 一个会话跑测试时，你可以审批另一个会话的命令，顺手检查 Git 或 SVN 的代码差异。每周都要做的项目总结，也可以保存为任务，按时生成报告。

[下载 Windows x64 版](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) · [查看 v0.4.3 更新说明](docs/releases/v0.4.3.md) · [▶ 观看 22 秒演示（MP4）](docs/media/codepaw-demo.mp4)

![CodePaw 的「开始新会话」首屏，抱着笔记本电脑的猫猫和两个小伙伴出现在项目选择器与输入框上方](docs/media/new-session-zh.png)

## 一眼看清各个会话的进度

会话可以平铺，也可以按项目分组。右侧预览栏会标出哪些任务还在运行、哪些已经完成、哪些需要你回复。双击会话标题可以放大，按 `Esc` 回到平铺视图。

想给会话腾出更多横向空间，可以在「会话预览」标题旁点「切换到底部 Dock」。点击项目名平铺该项目的会话，再点一次取消筛选。长名称会保留首尾，悬停或用键盘聚焦可查看全名和路径。项目名下方每根刻度代表一个会话，滑过可预览最近一轮对话，点击切换。点网格图标查看全部会话，点最右侧按钮恢复侧栏。

任务运行时，按 `Ctrl+Enter` 可以给当前任务补充要求，按 `Enter` 则把消息排到下一轮。

本地项目与 Codex 双向同步，分组由 CodePaw 单独保存。移除项目会保留文件和历史会话。临时问个问题时，按 `Ctrl+Shift+N` 就能在独立目录里开始对话，项目列表里不会多出一个文件夹。

[![三个平铺的 Codex 会话，分别在运行搜索测试、等待命令审批和展示已完成的文档修改](docs/media/sessions-zh.png)](docs/media/codepaw-demo.mp4)

## 按项目排队执行待办

在 **Todos** 看板上，可以为待办新建 Codex 会话，也可以交给已有会话继续做。同一项目的待办按顺序执行，不同项目可以并行。遇到提问或审批请求，点「待回复」列里的「去回复」就能回到对应会话。

![Todos 看板展示排队中、进行中、已完成和等待回复的任务](docs/media/todos-zh.png)

## 把重复工作设为定时任务

以每周五的项目总结为例，选择允许读取的项目会话，在设置里确认时区，再设定每周执行时间。每次运行都会保留输入快照、会话和产出文件。可以打开往期报告继续追问，也可以对比多次运行的结构化结果。定时任务需要 CodePaw 保持运行并连接 Codex，收起到托盘后也能执行。

- **复用资料**。输入 `@` 引用资源，输入 `$` 选择技能。把日期、选项或参考资料设为参数，同一份模板就能反复使用。
- **按需启用工具**。在会话或任务中选择 MCP 服务，并限制可以调用的工具。
- **在聊天中管理工作**。选中内置的 `$codepaw` 技能后，可以直接让 Codex 添加待办、创建定时任务或查看执行结果。敏感操作默认需要确认。

## 查看改动，运行测试

「版本控制」自动识别 Git 仓库和 SVN 工作副本，可并排查看差异、生成提交说明。Git 项目支持暂存和同步，SVN 项目可勾选提交、更新和处理文本冲突。SVN 使用本机的 `svn.exe`，无需为 Git 项目安装。用内置 PowerShell 终端跑测试，遇到报错时可以选中相关输出，直接发给 Codex 分析。

![Git 页面并排显示项目搜索功能的修改，下方 PowerShell 终端显示六项测试通过](docs/media/git.png)

## 开始使用

CodePaw 支持 **Windows x64**，需要 **WebView2**。使用前请先在本机安装并登录 **Codex**。

1. 从 [GitHub Releases](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) 下载并运行 `CodePaw-Setup.exe`。
2. 从侧栏选择已有的 Codex 项目，或点「项目」旁的文件夹图标添加目录。
3. 按 `Ctrl+N` 新建会话，选择项目后发送任务。按 `Ctrl+K` 可以查找并继续之前的会话。

**升级前请先退出旧版窗口和托盘进程。** 首次启动会自动将旧版待办、项目分组、快捷指令、会话标记、偏好、最近资源和工作区快照导入 SQLite。待办、草稿和待发消息的附件保存在工作区的 `attachments` 目录。请核对内容后再继续队列，避免交替使用新旧版本。

[查看完整使用与构建指南](docs/guide.zh-CN.md) · [首次升级与备份](docs/guide.zh-CN.md#首次升级与备份)
