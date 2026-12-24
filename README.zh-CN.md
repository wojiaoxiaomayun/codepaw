<p align="center">
  <img src="public/codepaw.png" alt="" width="88">
</p>

<h1 align="center">CodePaw</h1>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

**CodePaw 是一款能同时管理多个 Codex 会话的 Windows 桌面应用。** 一个会话在跑测试时，你可以在同一个窗口里审批另一个会话的命令，顺手检查第三个会话刚改完的文件。

[下载 Windows x64 版](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) · [▶ 观看 22 秒演示（MP4）](docs/media/codepaw-demo.mp4)

![CodePaw 的「开始新会话」首屏，抱着笔记本电脑的猫猫和两个小伙伴出现在项目选择器与输入框上方](docs/media/new-session-zh.png)

## 一眼看清各个会话的进度

会话可以平铺，也可以按项目分组。右侧预览栏会标出哪些任务还在运行、哪些已经完成、哪些需要你回复。双击会话标题可以放大，按 `Esc` 回到平铺视图。

任务运行时，按 `Ctrl+Enter` 可以给当前任务补充要求，按 `Enter` 则把消息排到下一轮。

[![三个平铺的 Codex 会话，分别在运行搜索测试、等待命令审批和展示已完成的文档修改](docs/media/sessions-zh.png)](docs/media/codepaw-demo.mp4)

## 按项目排队执行待办

在 **Todos** 看板上，可以为待办新建 Codex 会话，也可以交给已有会话继续做。同一项目的待办按顺序执行，不同项目可以并行。遇到提问或审批请求，点「待回复」列里的「去回复」就能回到对应会话。

![Todos 看板展示排队中、进行中、已完成和等待回复的任务](docs/media/todos-zh.png)

## 查看改动，运行测试

「版本控制」自动识别 Git 仓库和 SVN 工作副本，可并排查看差异、生成提交说明。Git 项目支持暂存和同步，SVN 项目可勾选提交、更新和处理文本冲突。SVN 使用本机的 `svn.exe`，无需为 Git 项目安装。用内置 PowerShell 终端跑测试，遇到报错时可以选中相关输出，直接发给 Codex 分析。

![Git 页面并排显示项目搜索功能的修改，下方 PowerShell 终端显示六项测试通过](docs/media/git.png)

## 开始使用

CodePaw 支持 **Windows x64**，需要 **WebView2**。使用前请先在本机安装并登录 **Codex**。

1. 从 [GitHub Releases](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) 下载并运行 `CodePaw-Setup.exe`。
2. 从侧栏选择已有的 Codex 项目，或点「项目」旁的文件夹图标添加目录。添加和移除本地项目会同步到本机 Codex，分组仅保存在 CodePaw 中。
3. 按 `Ctrl+N` 新建会话，选择项目后发送任务。按 `Ctrl+K` 可以查找并继续之前的会话。

[查看完整使用与构建指南](docs/guide.zh-CN.md)
