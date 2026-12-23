# CodePaw 使用指南

[返回中文介绍](../README.zh-CN.md) · [English overview](../README.md)

CodePaw 在 Windows 上通过 MyGo 加载 Vue 3 界面，Go 后端通过标准输入输出连接本机的 [Codex App Server](https://learn.chatgpt.com/docs/app-server)。桌面版内嵌网页资源，不需要单独启动前端服务器。

[会话面板](#会话面板) · [设置](#设置) · [Todos 待办](#todos-待办) · [Git 变更](#git-变更) · [项目与终端](#项目与终端) · [从源码构建](#从源码构建) · [验证](#验证)

## 开始使用

从 [GitHub Releases](https://github.com/wojiaoxiaomayun/codepaw/releases/latest) 下载 Windows x64 安装包 `CodePaw-Setup.exe`。默认安装到 `%LOCALAPPDATA%\Programs\CodePaw`，也可选择其他可写目录。安装完成后可从开始菜单打开，或在安装向导中勾选「创建桌面快捷方式」。需要 WebView2 以及已安装和登录的 Codex。左下角的“已连接”代表本地服务连接正常，模型调用仍取决于本机账号和配置。

### 数据与卸载

程序与用户数据分开保存。可在「设置 → 关于与更新」打开以下两个目录。

| 目录 | 内容 |
| --- | --- |
| 工作区目录 `%LOCALAPPDATA%\CodePaw` | WebView2 的项目列表、分组、主题、设置、待办、工作区、草稿和附件数据，以及图标缓存 |
| 配置目录 `%APPDATA%\CodePaw` | 外部编辑器配置、窗口状态等 |

在 Windows「设置 → 应用 → 已安装的应用」中卸载 CodePaw 会保留这两个目录。同一用户重新安装到其他位置后可以继续使用。需要备份时先从托盘退出再复制两个目录。项目源文件和通过路径引用的文件仍在原位置，Codex 登录与会话历史由本机 Codex 管理。

### 会话面板

窗口操作与面板共用一条顶栏。拖动顶部空白处或左上角的 CodePaw 标志可以移动窗口，双击可以最大化或还原。最小化、最大化和关闭按钮在右上角。

1. 点击首页输入框上方的“选择项目”，从分组下拉菜单中选择项目。可按分组名、项目名或路径搜索，方向键移动，Enter 选择，Esc 关闭。同名项目会显示路径。用侧栏“项目”旁的文件夹按钮添加目录。
2. 点击“新建会话”或按 Ctrl + N 可直接打开空白会话面板。可以先写任务或添加附件，再从输入框上方选择项目。若尚未选项目，按 Enter 会展开项目菜单，选好后再按 Enter 发送。Shift + Enter 换行。首次发送时才创建 Codex 线程并固定项目。
3. 点“历史会话”可按标题搜索。打开历史只读取消息，第一次发送时才在原线程续聊。任务结束后可以调整下一轮的权限。
4. 重复新建或打开历史，就会自动平铺。三个会话默认左一右二，工具栏可切为三列。四个会话自动四等分。超过两行时会保持原来的行高，向下滚动可查看其余会话。拖动标题左边的手柄交换位置，双击标题放大，Esc 恢复。右上角可以切到按项目分组。
5. 右侧“会话预览”仅在会话面板显示，列出当前打开的所有窗口，包括其他项目和分组的窗口。新窗口显示“待输入”，有历史消息的窗口显示“待继续”。发送后可看到最近一轮提问、图片缩略图、回复片段和任务状态。点缩略图直接打开对应会话，点预览栏右上角的按钮可收起为状态图标。
6. 预览跟随窗口，无需单独关闭。点对话框上的 × 可收起会话并移除预览。如果任务仍在执行，会话转入后台，预览保留到任务结束后你再次打开并收起对话。需要停止时，点输入框右下角的方块。收到审批请求时，检查命令、路径或修改内容后选择允许或拒绝。
7. 面板启动时会为自己的 Codex 服务开启默认模式交互式提问，不修改全局配置。收到「问题」卡片时，可点选编号选项或自行填写答案，再点「发送」。右上角的 × 只收起卡片，再点可展开。如果模型先结束了本轮，提交答案会在同一会话里继续。普通文本里的问题可以直接在聊天框里回答。
8. 如果在异步提问后中断了本轮，可从历史会话打开原对话。最后一条消息仍是未答的异步问题时，点「回复这个问题」可以重新打开选项，提交前不会启动任务。

Ctrl + N 新建，Ctrl + K 查历史，Ctrl + B 折叠侧栏。

放大会话时，内容会从原来的平铺位置展开。拖动交换会话、切换侧栏和勾选待办时也有动效。系统启用“减少动态效果”后，界面会直接切换。运行中的会话仍会显示小猫敲键盘、状态文字扫光和命令旋转圈，节奏会放慢。

拖动左侧栏右边缘可调整宽度，松开后会在本机记住。双击分隔线恢复默认宽度。也可以按 Tab 聚焦分隔线，用左右方向键调节，Home 和 End 可直接调到最窄或最宽。

## Codex 和内置终端的端口

在 Windows 上，顶部工具栏右侧、主题按钮左边常驻「端口」入口，窄窗口下只显示图标。所有会话共用这个入口。有服务时显示监听数量，列表为空或读取失败时可展开查看状态并手动刷新。窗口可见时每 4 秒刷新，切回窗口或展开列表时也会刷新。

- 列表按进程分组，标注「Codex」或「终端」。终端服务显示打开该终端时选择的项目，悬停可查看完整路径。点击地址复制 HTTP 链接，点击右侧箭头用默认浏览器打开。
- 每个端口都有「关闭」按钮。同一进程在多个地址上监听同一端口时只计一次。确认关闭会强制结束对应的服务进程，保留终端标签页和 PowerShell。
- 如果一个进程同时监听多个端口，面板会列出所有受影响的端口。只有确认「停止整个服务」才会一起关闭。进程或监听地址发生变化时需重新确认。
- 只跟踪本次运行中能确认归属的 TCP 监听端口，包括在内置终端执行 `npm run dev` 等命令启动的子进程。终端的 PowerShell 主进程、外部终端、其他实例和上次运行遗留的服务都不在列表中。由 WSL、Docker 或独立进程代为启动的服务可能无法识别。
- 通过 Windows 作业对象和已核实的父子进程关系识别服务。即使 Codex 的命令已经结束，已识别且仍在运行的子进程也可继续管理。退出 CodePaw 不会通过此功能自动停止服务。

## 系统托盘

- 默认点主窗口右上角的 × 会收起到 Windows 托盘。运行中的任务和已启动的待办队列会继续执行。鼠标停在图标上可查看运行、待处理和排队数量。
- 点击托盘图标或再次打开 EXE 返回原窗口。右键菜单可以直接打开 Todos，或选择「退出应用」。退出时如果还有任务，会要求确认。需要单独再开一个窗口时可运行 `CodePaw.exe --new-window`。
- 在「设置」的「窗口与通知」中关闭「关闭窗口时收起到系统托盘」并保存，点 × 就会退出。退出应用会断开服务并中断运行中的任务。

## 消息操作

- 可以复制自己发送的消息和模型的正式回复。正式回复中的代码块可单独复制。执行过程、计划、思考摘要和中间说明不显示复制按钮。
- 选中回复里的文字或代码，点「添加到对话」，引用会放入该会话的草稿。可以连续添加多段。悬停或单击输入框上方的引用卡片，能查看原文、逐条写评论或移除引用。评论框里按 Enter 完成编辑，Shift + Enter 换行。发送消息时才会附上所选原文和评论。
- 回复中的 HTTP 和 HTTPS 网址可以单击，用系统默认浏览器打开。支持带标题的 Markdown 链接、直接写出的网址和单独放在行内代码中的网址。悬停可查看目标地址，代码块中的示例保持原样。
- 单次粘贴超过 1,000 个字符或 15 行时，输入框会在光标处插入折叠的文本块。可以粘贴多段，点文本块查看或修改原文，点「×」单独移除。手动输入不会触发。发送时按原顺序传递完整文字，照常占用模型上下文。对话中可分别展开每一段，缺少位置标记的历史记录仍按整条长消息折叠。
- 正文超过 400 个字符或 8 行时，输入框显示行数和字符数，可点「展开编辑」。聊天和历史会话里的长消息默认最多预览 4 行，点「展开全文」可在气泡内滚动阅读。折叠仅影响显示，发送、复制和编辑仍使用完整正文，实际可发送的长度受模型上下文限制。
- 回复完成后，面板会在本地绘制 `mermaid` 代码块中的流程图、时序图、类图、甘特图等。未标语言的代码块也会识别 `flowchart TD` 等常用开头。点击图表可放大，切换到「源码」可查看原文。复制按钮始终复制源码，绘制失败时会自动显示源码。
- 点自己的消息下方的「编辑并重发」，可调整文字和附件。发送后会在原会话追加一条消息，保留原消息和输入框草稿。会话忙碌时可排队发送。
- 「复制回复」和「从此回复新建分支」在本轮用时右侧。没有用时记录时，按钮显示在正式回复下方。新分支会保留截至该轮结束的对话，沿用当前项目和会话设置，项目文件仍然共用。

## 执行过程和追加消息

- 运行时可在对话底部查看已用时间。每轮结束后，整轮用时显示在回复和文件变更卡片下方，停止或失败的轮次也会标明状态。点击带箭头的用时可查看开始和结束时间。历史记录缺少计时数据时不显示用时。
- 收到 Codex 的用量数据后，会话累计 Token 数显示在输入框下方中央，悬停可查看精确数量。
- 连续的命令、文件编辑和工具调用会汇总到「执行过程」，默认折叠。展开后先显示命令、状态、退出码和耗时。点击某一步的「查看结果」才会展示该步的输出、错误信息或文件列表。结果可以独立收起，长输出保留末尾 10 万个字符。
- 开启「精简执行细节」只隐藏执行记录和思考摘要。用户消息、AI 中间说明和最终答复都会保留，任务结束后也能看到。运行时会用一行显示当前操作。
- 任务运行中，按 Ctrl + Enter 或点「立即引导」把补充要求发给本轮。按 Enter 或点「排队发送」则在前一轮完成后按顺序逐条开启新一轮。Shift + Enter 换行。引用其他会话需要在新一轮授权，请排队发送。
- 每个会话单独排队。拖动待发消息可调整发送顺序，也可聚焦左侧手柄后按 Alt + ↑ / ↓ 排序。已在发送的消息保持原位。队列中可以暂停、移回输入框编辑、移除或改为立即引导。等待回复或审批时不会启动下一轮。失败、停止、断线后，请检查队列再点「继续发送」。

## 会话恢复、通知和管理

- 「窗口与通知」中的「启动时恢复会话、布局和草稿」默认开启。会话窗口顺序、平铺或分组布局、输入框草稿、附件和待发消息保存在本机。重启只加载历史，队列保持暂停。关闭恢复并保存可清除本机恢复记录。
- 任务完成、失败、等待审批或需要回复时会发送 Windows 通知。点击通知可以打开对应会话。系统通知设置和勿扰模式可能会影响横幅显示。
- 历史列表可重命名、置顶、收藏和归档。置顶和收藏保存在本机，改名和归档会同步到 Codex。可在「已归档」里恢复会话。
- 默认按标题查找。开启「全文搜索」会在当前项目或分组内逐页查找标题、提问和回复，点击匹配片段跳到原消息。切换筛选条件或清空搜索可以停止查找。

## 浏览长会话

每个会话左侧的短线对应一条已加载的提问，亮线标记当前轮次。悬停可预览文字和首张图片，点击跳到提问。聚焦短线后，也可以按上下方向键预览，按 Enter 跳转。短线过多时可在短线上滚动，点击上方的“…”加载更早的对话。

历史会话每次读取 5 轮。消息列表只渲染可视区附近的消息，单条 Markdown 回复仍按完整消息排版。上翻阅读时新回复不会打断滚动，点击底部向下箭头可以恢复跟随。

## Codex 额度

设置齿轮左侧的圆环表示剩余额度。若 Codex 同时返回多个周期，圆环显示其中最低的剩余比例。悬停可查看各周期的百分比，点击可查看套餐、重置时间、积分余额等详情。收起侧栏后，圆环会和齿轮一起移到右上角。

面板通过 [Codex App Server](https://learn.chatgpt.com/docs/app-server) 只读查询额度，并接收额度变更通知。窗口可见时每 5 分钟刷新一次，到达重置时间也会重新查询。点击详情右上角的刷新按钮可立即更新。刷新失败时会标出上次的数据，断线或切换账号时会清空旧记录。

## 设置

点击左下角齿轮或按 `Ctrl + ,` 打开设置。侧栏收起时，齿轮在右上角。左侧可切换「模型与权限」「外观」「外部编辑器」「网络代理」「窗口与通知」「关于与更新」。切换分类会保留修改，点「保存设置」一起保存到本机。取消或按 Esc 可放弃本次修改。

「全部恢复默认」会重置所有分类的选项，点「保存设置」后生效。

### 关于与更新

- 点击左上角的版本号即可查看当前版本。默认启动时和每隔 6 小时检查 [GitHub 正式版](https://github.com/wojiaoxiaomayun/codepaw/releases)。关闭「自动更新」并保存后，仍可手动点击「检查更新」和「下载更新」。
- 自动更新会下载新版程序，核对文件大小、SHA-256 和 Windows x64 格式，备份旧程序后原位替换。不会自动退出或打断会话。设置齿轮出现提示点后，可点「立即重启」或下次启动时使用新版。若有未完成任务、排队事项或打开的终端，会先提示重启的影响。选择「立即重启」继续，选择「稍后重启」则保留当前工作和已下载的更新。
- 关闭窗口默认收起到托盘。需要手动重启时，先结束任务并关闭终端，从托盘退出应用后再打开。要回退时，退出应用，将同目录的 `CodePaw.exe.codepaw.bak` 恢复为原文件名，并关闭自动更新。重命名过 EXE 时备份名也会相应变化。
- 检查更新和下载新版程序都会使用「网络代理」中已保存的配置，自动更新与手动更新一致。网络或目录权限有问题时，可从发布页手动下载。旧版没有更新入口时需要先手动换成支持更新的版本。

### 外观

- 「设置 → 外观 → 输入框炫光」默认开启，独立于 Windows 的动画效果设置。新建会话和对话中的输入框获得焦点时，边缘会出现流光。关闭并保存后只保留静态边框。
- 在「设置 → 外观 → Markdown 渲染主题」中可切换 CodePaw（默认圆角表格）、GitHub（网格和隔行底色）或 Notion（简洁横线）。AI 回复和 Markdown 文件预览共用设置，适配深浅模式。切换时可直接预览，保存后下次启动仍会保留。
- 将鼠标移到表格上，点击右上角的复制按钮即可复制原始 Markdown 表格，包含链接、转义字符和列对齐标记。宽表格可在表格区域内横向滚动。

- 首次使用和“全部恢复默认”时采用鸢紫主题。已保存的主题色保持不变，早期未记录主题色的会话设置沿用青柠。首页和空白会话的插画、Geist 和 Geist Mono 字体均随应用打包。
- “主题色”有青柠、薄荷、晴空、靛蓝、鸢紫、蔷薇、珊瑚和琥珀八款预设。点击色块或用方向键切换可即时预览。右上角的深浅模式切换会保留选色，项目分组和状态提示各自保留原色。
- 侧栏、窗口、托盘和任务栏都使用抱云猫图标。蓝云底部的光晕随主题色预览，取消后恢复原色。点击“保存设置”或切换深浅模式后，面板会同步桌面快捷方式的图标。桌面上还没有快捷方式时，可以在色板下方点击“创建桌面快捷方式”，使用已保存的颜色。
- 仅同步当前用户桌面和任务栏中直接指向当前程序的快捷方式，不会自动固定应用。Windows 可能会暂时保留固定图标的旧颜色。资源管理器中 `CodePaw.exe` 文件本身使用内置的默认图标。

### 外部编辑器

- 在「外部编辑器」里点「添加编辑器」，选择编辑器程序（如 VS Code 的 `Code.exe`）或指向该程序的桌面快捷方式（`.lnk`）。可以添加多个编辑器，点击名称可改名，点垃圾桶可移除。最后点「保存设置」。
- 点击会话右上角的文件夹下拉按钮，或打开左侧项目的「⋯」或右键菜单，选择「用 VS Code 打开」等选项即可打开对应目录。菜单中的「配置编辑器…」可直接进入设置。
- 选择快捷方式时，面板会保存目标程序路径。启动编辑器时只传入所选目录，忽略快捷方式原有的参数。编辑器需支持从命令行打开目录。
- 添加编辑器和启动面板时会从目标 EXE 读取原生图标，在设置、项目和会话菜单中显示。快捷方式的箭头和自定义图标不会带入。读不到图标时显示通用代码图标。
- 配置保存在 `%APPDATA%\CodePaw\editors.json`。移除条目或「全部恢复默认」并保存会清除对应配置，已安装的编辑器不受影响。

### 模型与权限

- 在这里选择默认模型、推理强度和访问权限。默认跟随 Codex 的模型和推理强度，访问权限为项目编辑。
- 首页、新建会话和从历史首次打开的会话会采用保存的设置。项目菜单只用于选项目。需要临时调整模型、推理强度或访问权限时，在输入框下方修改。已打开或收起的会话保留自己的选项。
- 模型选“跟随 Codex 设置”时，新建会话使用本机默认模型，续聊沿用原会话模型。已保存的模型暂不可用时，面板会提示并临时使用此行为。

### 网络代理

- 点左下角齿轮，在「网络代理」中选择「自动」「直连」或「手动代理」。默认的「自动」沿用启动面板时的网络环境。「直连」清除子进程继承的代理并设置 `NO_PROXY=*`。
- 手动模式支持 HTTP 和 HTTPS 代理，例如 `http://127.0.0.1:7890`。只填主机和端口时默认使用 HTTP。不支持在地址中填写账号和密码。回环地址默认绕过手动代理。
- 「测试连接」按当前填写的配置单独测试，不保存设置，不创建对话。ChatGPT 登录时通过 Codex 查询额度，API 密钥和自定义服务只检查模型列表地址是否可达，不发送密钥。网络连通不保证账号有权调用特定模型。
- 保存后，下一次检查或下载更新就会使用新配置。面板的 Codex 服务会重新连接，有任务或审批时会等它们结束后再切换。配置保存在当前电脑，适用于应用更新、面板启动的 Codex 会话、待办执行和 Git 提交说明生成。不会修改系统、官方客户端或普通 Git 命令的代理设置。

## 附件和快捷输入

- 在聊天和 Todos 输入框中，点击回形针选择文件，或把文件拖入输入框或会话。也可以在资源管理器中复制一个或多个文件，再用 Ctrl + V 粘贴。每条消息最多 8 个文件，点击 × 可移除。
- PDF、Word、Excel、压缩包等文件会标注「路径」。悬停可核对完整路径，发送后可展开查看。消息里只会附上路径，Codex 会按会话权限和可用工具读取本机文件。待办执行前请保留原文件。拿不到路径时，可改用回形针或直接粘贴完整路径。
- 支持粘贴截图。PNG、JPEG、WebP 和 GIF 图片可点击缩略图预览，也可单独发送，需要模型支持图片。直接发送的图片和文本合计最多 12 MB，有本地路径的超限文件会改用路径引用。
- 历史会话中的图片按原比例显示，点击缩略图可查看原图。面板只读取 Codex 标记为图片附件的本机文件。原图被移动或清理后，会显示文件名和“图片不可用”。
- UTF-8 文本和代码文件合计最多 128 KB，发送时会将文件名和完整内容附到消息中。图片和文本随消息交给当前 Codex 服务，可能保存在会话历史中。发送前请注意检查敏感信息。
- 输入 `@` 同时搜索文件和会话，也可以切换到“文件”或“会话”。引用文件时先选项目，再输入文件名或相对路径。选中文件后，输入框中会出现可移除的文件块。发送时保留原始 `@相对路径`，不会自动附上预览内容。目录仍以路径文本显示。
- 已发送的用户消息和历史消息也会把文件引用显示为文件块，只显示文件名和已有的行列范围。可悬停预览或单击打开全文。复制消息和编辑重发时会保留完整相对路径。
- 将鼠标悬停在文件块或回复中的项目文件引用上可速览文件，单击可打开完整预览。支持 `src/submit.ts:167`、`src/submit.ts#L167-L198` 等行号写法。预览会定位并标出引用行，优先采用 Markdown 链接中的路径。
- Markdown 默认显示排版后的文档，可搜索正文并切换到「源码」。文档中的相对路径图片按需从当前项目读取，不请求远程图片。带行号或选区的引用（如 `README.md#L7-L10`）直接显示源码，Ctrl + G 也会切到源码。选中源码后可右键引用。
- 图片预览显示像素尺寸和文件大小。单击打开大图，滚轮缩放，拖动查看放大后的细节，点击缩放比例恢复原始大小，双击图片适应窗口。支持 12 MB 以内的 PNG、JPEG、GIF、WebP，以及可切换源码的 UTF-8 SVG（4 MB 以内）。
- 全文预览中，Ctrl + F 搜索，Enter 和 Shift + Enter 切换到下一处和上一处匹配，Ctrl + G 输入行号后按 Enter 跳转，Esc 关闭。可复制全文或选中文本复制。
- 从 `@` 候选列表的小眼睛打开速览，点击或选中代码会保留左侧筛选。速览和全文预览都可以选中代码后右键「发送到输入框」，将选区插为文件引用，例如 `submit.ts:7:8-9:20`。行列从 1 开始，结束位置为选区右边界。再次打开可看到高亮的选区。只在手动发送消息时提交相对路径和位置，预览不会附加源码。
- 预览按需读取当前项目内不超过 4 MB 的 UTF-8 文本。历史消息中显示的是打开预览时的工作区文件。Shiki 在本地按需加载语言，未识别的文件按纯文本显示。
- 输入 `@` 并选择“会话”，按标题搜索，当前项目的结果优先。可同时选多个项目的会话。点卡片查看项目和 ID，点 × 移除。发送时只附上显示标题和会话 ID。已发送的引用可点击右上箭头打开原会话，旧版摘录仍可展开阅读。
- Codex 可调用面板的只读工具 `read_referenced_thread`，按需翻页或按关键词搜索原会话中的提问与回复。每次最多返回 8,000 个字符，长回复可以继续读取。工具会排除附件、旧引用块、思考过程和工具日志。读到的文字会进入当前模型上下文，可能保存在当前会话历史中。
- 工具通过本机回环地址提供，只能读取本轮用 `@` 选中的会话，手动输入 ID 不会授权。下轮若需再次查询，请重新选择。面板不会修改 Codex 的全局配置，也不会在原会话中启动任务。
- 输入 `/` 打开快捷命令。用 `/model`、`/effort`、`/permissions` 调整本会话设置，`/attach` 添加附件，`/mention` 引用文件或会话，`/new` 新建会话，`/resume` 进入历史列表。有本轮变更时可用 `/diff` 查看。可用选项随会话状态而变。
- 每轮对话结束后，回复下方会显示「已编辑文件」卡片，默认展示前三个文件。停止或失败时，已应用的修改也会汇总。点击输入框右下角的增删行数、输入 `/diff` 或点击卡片的「查看变更」，都能打开同一个变更预览窗口。左侧选择文件，右侧可切换并排和单列对比。任务运行时，窗口会随本轮变更更新。
- Word（.doc、.docx）、Excel（.xls、.xlsx）和 PDF 文件旁有「打开」按钮，点击后用系统默认应用打开当前项目里的文件。通过脚本生成、没有变更记录的文档，只要最终回复里有可识别的本地路径或链接，也会在回复下方列出。面板只检查这些路径，不扫描项目。历史会话打开的是文件的当前版本。
- 本次运行中有可用快照时，可从变更卡片撤销单文件或整轮剩余变更。确认前请核对文件列表。撤销会移除本轮新增的文件，恢复本轮编辑之前的内容，保留原先未提交的修改。任何选中文件已被后续修改时，整次撤销会停止。操作仅影响工作区，不会改动 Git 暂存区或对话记录。
- 撤销快照只保留在内存中，最多保留最近 32 轮、共 64 MB，限项目内单个不超过 4 MB 的普通文本文件。重启前的历史、链接、项目外文件和没有捕获到完整变更的操作无法撤销。
- 卡片只展示 Codex 为这一轮返回的变更。优先统计整轮差异，如果只有逐次编辑记录，同一文件会合并显示，多次编辑的行数标为「累计」。未获批准或执行失败的编辑不计入统计。没有保存变更记录的历史轮次无法还原，查看时不会读取当前工作区或改写文件。
- `/skills` 或 `$` 搜索当前项目可用的 Codex 技能。选中后会在输入框上方显示技能标签，发送时随消息调用。`/plan` 和 `/review` 插入可编辑的提示词，需手动发送。
- 菜单用 ↑ ↓ 移动、Enter 或 Tab 选中、Esc 关闭。要直接发送带有这些符号的原文，可先按 Esc。小窗口会收起部分工具栏图标，键盘输入仍然可用。

## Todos 待办

- 点击左侧「Todos」查看待办。已有项目或分组筛选时会沿用当前范围。点击左侧其他项目或分组切换列表，点页面上的「全部待办」或再点一次「Todos」回到总览。
- 看板分为「待办」「进行中」「已完成」「待回复」四列。宽屏下各列独立滚动，窄窗口会自动换行。左侧数字表示未完成数。可以按状态筛选，搜索内容、项目路径和附件名。
- 输入框与聊天共用，支持选择、拖放或粘贴文件和图片、用 `@` 引用文件和会话、用 `/` 查看命令或添加技能。Enter 保存，Shift + Enter 换行。
- 输入框上方的项目下拉菜单与首页一样按分组展示，支持搜索分组名、项目名或路径。同名项目会显示完整路径。在项目内新增时自动归入该项目，在分组内新增时只列出组内项目。总览还可选择「未关联项目」。
- 点「添加」只保存到本机。选好项目后，点「新建会话」可搜索本项目的历史会话，或选择已经打开的会话。也可以点卡片「执行」旁的下拉箭头，切换到上次执行的会话或改回新建。选择会随待办保存，切换项目会清除选择。点卡片上的会话名可以查看对话。
- 点「执行」加入队列，空闲时立即运行。未选择会话时默认新建，已选择时在原会话里开启新一轮，保留原输入框草稿。执行期间采用待办保存的模型、推理强度和权限，旧版待办沿用面板默认设置。未关联项目时先选择目录，再点「保存并执行」。
- 「批量执行」会列出当前项目、分组和搜索范围内尚未完成且已关联项目的待办。确认后按创建时间从早到晚加入队列。排队中的卡片可以移到队首或取消排队。暂停队列不会中断正在运行的任务。
- 同一项目按队列顺序执行，不同项目默认最多并发 3 条，可在「执行队列」中设为 1 到 8 条。降低上限会等待已有任务结束，等待回复或审批的任务仍占用名额。指定会话在面板中忙碌时会等它空闲，找不到会话会提示。官方客户端的运行状态可能不可见，请等原客户端结束后再继续。
- 执行时可留在看板继续启动其他任务。收到 Codex 提问或审批请求时，卡片移到「待回复」，点「去回复」打开对应会话。审批和回复仍由你处理。请求处理后卡片回到「进行中」，本轮成功结束后进入「已完成」。普通文本中的问句不会触发「待回复」。
- 失败或停止的任务会回到「待办」并显示原因，暂停该项目后续排队的待办，其他项目继续。检查后可在队列栏继续。断线或重启后，剩余队列会暂停，需点「继续队列」。已中断的任务需要手动重试。空闲的待办可以手动勾选完成、编辑、移动项目或删除。删除待办不会删除历史会话。

## Git 变更

- 在首页或待办输入框上方选好 Git 项目后，项目名右侧会显示当前分支。新建空白会话时，也可以在输入框上方切换分支，切换时保留草稿。可按名称搜索本地分支和本机已知的远程分支。首次选择远程分支会在确认后创建同名本地跟踪分支。
- 切换立即作用于整个工作区，所有使用该目录的会话都会看到变化。待办不会保存分支或在执行时切回。工作区有未提交的修改或面板有任务在该目录运行时会先提示确认。如果切换将覆盖文件，Git 会停止，面板不会强制切换或自动储藏修改。
- 在「Todos」下方点「Git」。可在左侧选择项目，也可以点击顶部的项目名，按分组、项目名或路径搜索并切换目录。当前分组优先显示，其他分组也可直接选择。选择子目录时会显示整个仓库的变更，顶部可以核对仓库路径和当前分支。需要本机安装 Git。选择普通文件夹不会初始化仓库。
- 左侧按「合并冲突」「已暂存的更改」和「更改」列出文件，支持按路径筛选、展开和折叠目录。点文件在右侧查看差异。已暂存文件比较 HEAD 与暂存区，其他文件比较暂存区与工作区。红色为删除，绿色为新增。右上角可跳到上一个或下一个差异块，或切换到单列。窗口重新获得焦点时自动刷新，也可手动刷新。
- 点击文件旁的「＋」暂存该文件，点击「−」取消暂存。「更改」标题右侧的「全部暂存」会把整个仓库中可暂存的更改一次加入暂存区，包含新增、修改、删除和未跟踪文件，跳过未解决的冲突和嵌套仓库内部的改动。部分暂存的文件会更新到工作区版本。
- 在「更改」中点文件旁的撤销箭头，可将已修改或删除的普通文件恢复到暂存区版本。点「全部撤销」可批量处理，输入筛选条件后「撤销筛选项」只处理匹配的文件。请核对确认框中的文件清单，未暂存的修改会丢失。已暂存的内容和未跟踪的新文件都会保留。核对后若文件又有改动，操作会停止，需重新确认。
- 点击「已暂存的更改」右侧的「全部取消暂存」，可清空暂存选择并保留工作区文件和修改。两个批量按钮在分组折叠后仍可用。若筛选隐藏了部分受影响的文件，会先列出完整范围供确认。
- 填好说明后点击提交按钮或按 Ctrl + Enter，核对分支、文件和说明后确认。筛选文件不改变提交范围。未配置远程上游时只在本地提交。
- 点击「AI 生成」调用本机 Codex CLI 和面板默认模型，按已暂存的变更撰写中文提交说明。没有暂存时使用全部变更，包含未跟踪文件。生成时会将相应文件名和差异片段发给模型，可能消耗额度。会跳过常见密钥文件、二进制内容和过大的差异，无法识别所有敏感数据。请在生成前核对范围。一次最多读取 24 份差异，合计 48,000 字节。
- 说明可编辑、复制或恢复到生成前的草稿。草稿按仓库和分支保留到窗口关闭。生成本身不执行暂存或提交。Git 视图会暂时隐藏会话预览，不会中止运行中的会话。

### 远程更新与冲突

- 进入 Git 页、切换项目或手动刷新时检查当前分支的远程上游。页面可见且空闲时每 2 分钟检查一次，重新聚焦时至少间隔 30 秒。自动检查只执行 fetch，不合并、不推送。按钮上的 `1↓ 2↑` 表示待拉取 1 个提交、待推送 2 个提交。网络或凭据异常时保留上次已知数量，可点「重试」。
- 已暂存文件时，主按钮检查上游、提交已暂存内容并自动合并远程更新。分支分叉时会产生合并提交。没有暂存文件且有待同步提交时，主按钮显示「同步更改」。未暂存的修改不会被加入提交。若合并会覆盖这些修改，Git 会停止，已经创建的本地提交会保留。
- 下拉菜单可选择「仅本地提交」「提交并推送」「提交并同步」「仅拉取并合并」或「同步更改」。只有带推送或同步的操作会在确认后推送当前分支的全部待推送提交。「提交并推送」遇到远程更新会停止，「提交并同步」会尝试自动合并。离线时可用「仅本地提交」。
- 合并遇到冲突会暂停推送。在「合并冲突」中选择文件，逐处采用当前、采用传入、保留双方或直接编辑合并结果。点「保存并暂存」后再处理下一个文件。二进制文件和修改与删除冲突可以选择整个文件版本。超过 1 MB 的文件不提供行内编辑，超过 64 MB 的文件、链接和子模块冲突需在外部 Git 处理后刷新。
- 全部解决后点「完成合并」，合并说明留空时使用 Git 默认说明。完成后可再点「同步更改」推送。下拉菜单中的「中止合并」会放弃本次合并结果，保留合并前的本地提交。

## 项目快捷指令

- 在左侧项目的右键菜单中打开「快捷指令管理」，或点会话右侧的「＋」。可以添加 PowerShell 命令、选择图标、设置项目内的相对工作目录和环境变量。配置按项目路径保存在本机，环境变量明文存储，请勿填写密钥。
- 点「导入脚本」会自动读取项目根目录的 `package.json`，也可以填写子目录后重新识别。按 `packageManager` 和锁文件选择 npm、pnpm、Yarn 或 Bun。勾选后只添加指令，不执行脚本。名称含 deploy、publish 等关键词的指令默认开启执行前确认，运行前请核对实际脚本。
- 点击右侧图标在后台运行。悬停预览实时输出，可选中文本复制或单击网址。点击运行中的图标或「打开终端」可以在底部继续交互。预览从内存回放最近 1 MiB 的输出，退出应用后清除。
- 在快捷指令管理中拖动整行，或在会话右侧拖动图标，松开后自动保存顺序。也可聚焦指令名称或图标，按 Alt + ↑ / ↓ 调整顺序。右键可编辑、复制、重新运行、停止或删除。默认同一指令只启动一次，启用「允许同时运行多个实例」后，右键选「再启动一个」，在预览中切换实例。
- 同一项目的会话共享指令和运行状态。收起会话不影响运行，仍可在项目菜单里打开终端或停止指令。「停止」会结束该指令及其作业中的子进程。指令启动的服务也会出现在右上角的「端口」中。

## 项目与终端

- 左侧的「筛选项目或分组」可按项目名、目录路径或分组名查找。筛选时自动展开匹配的分组，按 Esc 清空输入后恢复原来的折叠状态。筛选本身不会改变当前页面或已打开的会话。
- 项目右侧「＋」新建会话。「⋯」或右键菜单可以用文件资源管理器、终端或已配置的编辑器打开项目，也可以移动项目到其他分组。打开的会话集中显示在右侧预览中。尚未发送的新会话草稿收起后仍可从预览找回。
- 点击会话右上角的文件夹下拉按钮，可用文件资源管理器、终端或已配置的编辑器打开该会话的工作目录。「在终端中打开」会在底部为该目录新建一个 PowerShell 标签，保留已有终端。
- 在会话右上角或左侧项目菜单中，点击「打开 Git」可查看当前项目的变更，点击「打开 Todos」可查看该项目的待办。此时新增的待办会自动关联该项目。
- 会话状态左侧依次显示未提交的文件数和当前分支。部分暂存的文件只计一次，包含未跟踪文件和未解决的冲突。工作区干净时只显示分支。悬停查看完整分支名和分类数量，点击进入对应项目的 Git 页面。
- 终端横跨左侧栏以外的整个主面板底部，在会话面板、Todos、Git 和历史会话中共用。点击「终端」、右侧箭头或按 Ctrl + 反引号展开或收起。展开时恢复当前标签，没有标签时显示空面板。点击「＋」或空面板里的「选择项目」才会打开项目选择器。
- 鼠标悬停在终端网址上可查看目标地址，按住 Ctrl 并单击鼠标左键可在系统默认浏览器中打开。支持 HTTP 和 HTTPS 网址，普通单击不会打开网页。
- 在终端里选中文字后右键，可点「复制」，也可展开「AI 分析」，选择本项目已打开的会话或「新建会话」。选中的内容会直接发送，无需再次确认。每个终端标签会标记来源会话或上次选择的会话。
- 没有选中文字时，右键选择「AI 分析」和接收会话，会先预览当前标签仍保留的全部输出，包括滚动历史。可在预览中删改日志、移除敏感信息，确认后才会发送。接收会话正在执行或等待回复时，消息会排队，输入框中的草稿和附件会保留。
- 点击「＋」先选择项目，选好后才会启动终端。右键点击标签，选择「复制标签页」可在原项目的初始目录新开独立终端，沿用原标签的 AI 会话选择，不会重新执行命令。
- 点击标签右边的「×」或右键选择「关闭标签页」可关闭该终端。仍在运行的终端会先要求确认。收起面板和切换页面都会保留终端，退出应用会关闭全部终端。
- 在终端内右键选择「粘贴」，或按住 Ctrl 点击鼠标右键，直接粘贴剪贴板中的文本。选中文本后按 Ctrl + C 复制，未选中文本时按 Ctrl + C 中断命令。
- 在终端内右键选择「清空终端显示」可清除当前标签的输出，不会停止进程。拖动面板上边缘调整高度，双击恢复默认高度。
- 新建终端会加载 PowerShell 的个人配置（`$PROFILE`），支持自定义提示符和 Git 分支。Windows Terminal 默认使用 Windows PowerShell 时，面板也使用系统自带的 Windows PowerShell。其他情况下优先使用 `pwsh.exe`，找不到时使用 Windows PowerShell。终端以当前 Windows 用户身份运行，独立于 Codex 会话的权限设置。
- 面板会读取 Windows Terminal 默认配置中的字体、字号、配色和光标样式。读取不到的选项沿用面板样式。修改配置后新建终端标签即可生效。启动目录仍使用所选项目，面板不会执行 Windows Terminal 配置里的附加命令。

## 项目分组

- 点击侧栏项目名，右侧只显示该项目的会话和历史记录。点击项目旁的“＋”会预选该项目，通用“新建会话”按钮始终打开未选项目的面板。选中的项目在侧栏高亮，再点一次或点击“会话面板”可查看全部项目。
- 点侧栏“项目”右侧的“＋ 分组”，输入名称、选择颜色，勾选项目后创建。可以搜索完整路径来区分同名文件夹，也可以先建空组。
- 每个项目归属一个组。可将项目拖到组名上，也可以右键项目或点击「⋯」，将鼠标移到「移动到分组」上，在旁边展开的二级菜单中选择目标组。移到“未分组”即可解除归属。
- 点组名筛选会话面板和历史会话，点击顶部的 × 清除筛选。右侧预览始终保留所有打开的窗口。组名旁的数字是项目数，绿点旁的数字是运行中的会话数。新建会话时当前组优先显示，可以按组名搜索。
- 点组名前的箭头折叠或展开。点击组名右侧的“…”批量调整成员、改名、换色、排序或删除分组。删除组后，组内项目回到“未分组”，文件和会话保留。
- 分组、排序和折叠状态保存在当前设备上。窗口右上角的“按项目分组”仍按各项目目录排列会话。

## 访问权限

- **只读** 允许读取文件，修改或提升权限前需审批。
- **项目编辑** 是初始选项。允许编辑项目文件，额外权限按需审批。
- **完全访问权限** 使用 Codex 的 `danger-full-access` 和 `never` 审批策略。Codex 可在当前系统用户的权限范围内读写项目外文件、联网并执行命令，无需逐次审批。仅对可信任务启用。开启后当前格子会显示橙色标记。

将完全访问权限保存为默认值后，新建会话和从历史打开的会话也会预选该权限。启动或恢复时，如果 Codex 返回的权限不符，面板会保留输入并暂停发送，请核对提示后重试。修改选项不会改变系统或 Codex 全局配置。

## 会话来源与限制

- 实时显示面板发起的任务、回复、命令输出、计划、文件变更、用量和待处理请求。具体内容由 Codex 发出的事件决定。
- 项目按工作目录识别，来源包括手动选择、本地 Codex 项目提示和已读取的历史记录。面板在本地保存分组、近期使用的目录和主题偏好。对话记录由 Codex 管理。
- 只读浏览本机非归档的 CLI、编辑器和 App Server 历史。官方客户端自行启动的任务不会同步实时状态。请等原客户端的任务结束再在这里续聊同一线程。多个会话同时修改同一目录时，建议分开负责不同文件。
- 部分依赖官方客户端的专属工具、MCP 交互表单和登录刷新流程暂未接入。无法恢复的会话可先在原客户端检查模型提供方、登录状态和项目目录。

## 从源码构建

本机使用 Node.js 24、npm 和 Go 自动工具链 1.27.5。需要重新构建时先退出正在运行的 CodePaw，在项目根目录执行以下命令。

```powershell
npm ci
npm run installer
```

`npm run installer` 会先执行 `npm run desktop`，生成图标、检查 TypeScript、构建界面和主程序，再用 NSIS 打包。首次打包会下载并校验固定版本的 NSIS，构建机需有 Windows 自带的 `curl.exe` 和 `tar.exe`。安装包为 `build/CodePaw-Setup.exe`，同目录的 `CodePaw.exe` 和 `CodePaw-windows-amd64.json` 供自动更新使用。`npm run dev` 只提供浏览器界面预览，没有桌面 IPC。

抱云猫原图位于 `tools/icon/kitten.png`。替换原图后先运行 `npm run icon`，生成 `public/codepaw.png`、含 10 种尺寸的 `build/CodePaw.ico` 和 Windows 嵌入资源。侧栏与桌面图标共用 `src/codepaw.svg` 的光晕和 `src/accents.json` 的色板。`npm run build` 在 `dist/icons` 中生成各主题的深浅两套 PNG 和多尺寸 ICO。面板会将快捷方式使用的图标缓存在 `%LOCALAPPDATA%\CodePaw\Icons`。

## GitHub 构建和发布

[Windows 工作流](https://github.com/wojiaoxiaomayun/codepaw/actions/workflows/windows.yml) 在向 `main` 推送、提交合并请求或手动触发时构建并运行 Go 测试，再验证安装、覆盖升级、卸载和换目录重装时的数据保留。通过后可下载构建产物。只有推送与 `package.json` 完全匹配的 `v主版本.次版本.修订号` 标签才会发布正式版。程序从最新 Release 获取清单，再按清单版本下载对应标签下的 EXE。

发布下一版时，在干净的 `main` 分支上运行以下命令。按版本变化选择 `patch`、`minor` 或 `major`。第一条命令会更新版本和锁文件、创建提交及本地标签。确认主分支构建成功后推送标签。

```powershell
npm version patch
git push origin main
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
git push origin "v$version"
```

## 验证

先构建一次，确保 `dist` 存在。可选测试分别读取当前目录的历史元数据和消息类型、查询当前账号额度、使用临时 Codex 配置和回环地址上的模拟模型验证图片传递、文件搜索、技能调用、双会话流式响应、跨页搜索引用与重启续聊。测试不会调用真实模型生成回复。

```powershell
$env:CODEPAW_CHECK_LOCAL = "1"
$env:CODEPAW_CHECK_QUOTA = "1"
$env:CODEPAW_CHECK_STREAM = "1"
$env:CODEPAW_CHECK_PORTS = "1"  # 验证本机 Codex 和内置终端启动的服务，含临时项目里的 npm run dev
go test -trimpath -count=1 -v ./...
go vet ./...
```

界面回归使用独立的浏览器测试数据。安装 playwright-cli 后，在一个终端执行 `npm run dev -- --port 51389 --strictPort`，再在另一个终端执行以下命令。

```powershell
playwright-cli -s=cbtest open about:blank
playwright-cli -s=cbtest run-code --filename=tests/panel.js
playwright-cli -s=cbtest close
playwright-cli -s=cbmotion open about:blank
playwright-cli -s=cbmotion run-code --filename=tests/motion.js
playwright-cli -s=cbmotion close
playwright-cli -s=cbports open about:blank
playwright-cli -s=cbports run-code --filename=tests/ports.js
playwright-cli -s=cbports close
playwright-cli -s=cbterminalai open about:blank
playwright-cli -s=cbterminalai run-code --filename=tests/terminal-ai.js
playwright-cli -s=cbterminalai close
playwright-cli -s=cblocalfiles open about:blank
playwright-cli -s=cblocalfiles run-code --filename=tests/local-files.js
playwright-cli -s=cblocalfiles close
playwright-cli -s=cblongtext open about:blank
playwright-cli -s=cblongtext run-code --filename=tests/long-text.js
playwright-cli -s=cblongtext close
playwright-cli -s=cbpaste open about:blank
playwright-cli -s=cbpaste run-code --filename=tests/paste-blocks.js
playwright-cli -s=cbpaste close
playwright-cli -s=cbproxy open about:blank
playwright-cli -s=cbproxy run-code --filename=tests/proxy.js
playwright-cli -s=cbproxy close
playwright-cli -s=cbedits open about:blank
playwright-cli -s=cbedits run-code --filename=tests/turn-edits.js
playwright-cli -s=cbedits close
playwright-cli -s=cbdocs open about:blank
playwright-cli -s=cbdocs run-code --filename=tests/documents.js
playwright-cli -s=cbdocs close
playwright-cli -s=cbgroup open about:blank
playwright-cli -s=cbgroup run-code --filename=tests/groups.js
playwright-cli -s=cbgroup close
playwright-cli -s=cbterminal open about:blank
playwright-cli -s=cbterminal run-code --filename=tests/terminal.js
playwright-cli -s=cbterminal close
playwright-cli -s=cbeditors open about:blank
playwright-cli -s=cbeditors run-code --filename=tests/editors.js
playwright-cli -s=cbeditors close
playwright-cli -s=cbsidebar open about:blank
playwright-cli -s=cbsidebar run-code --filename=tests/sidebar.js
playwright-cli -s=cbsidebar close
playwright-cli -s=cbtodos open about:blank
playwright-cli -s=cbtodos run-code --filename=tests/todos.js
playwright-cli -s=cbtodos close
playwright-cli -s=cbqueue open about:blank
playwright-cli -s=cbqueue run-code --filename=tests/todo-queue.js
playwright-cli -s=cbqueue close
playwright-cli -s=cbmessages open about:blank
playwright-cli -s=cbmessages run-code --filename=tests/message-actions.js
playwright-cli -s=cbmessages close
playwright-cli -s=cbquotes open about:blank
playwright-cli -s=cbquotes run-code --filename=tests/reply-quotes.js
playwright-cli -s=cbquotes close
playwright-cli -s=cbsentfiles open about:blank
playwright-cli -s=cbsentfiles run-code --filename=tests/sent-files.js
playwright-cli -s=cbsentfiles close
playwright-cli -s=cbfiles open about:blank
playwright-cli -s=cbfiles run-code --filename=tests/file-preview.js
playwright-cli -s=cbfiles close
playwright-cli -s=cbmedia open about:blank
playwright-cli -s=cbmedia run-code --filename=tests/preview-media.js
playwright-cli -s=cbmedia close
playwright-cli -s=cbmdtheme open about:blank
playwright-cli -s=cbmdtheme run-code --filename=tests/markdown-theme.js
playwright-cli -s=cbmdtheme close
playwright-cli -s=cbtimes open about:blank
playwright-cli -s=cbtimes run-code --filename=tests/turn-times.js
playwright-cli -s=cbtimes close
playwright-cli -s=cbgit open about:blank
playwright-cli -s=cbgit run-code --filename=tests/git.js
playwright-cli -s=cbgit close
playwright-cli -s=cbsync open about:blank
playwright-cli -s=cbsync run-code --filename=tests/git-sync.js
playwright-cli -s=cbsync close
playwright-cli -s=cbbranches open about:blank
playwright-cli -s=cbbranches run-code --filename=tests/git-branches.js
playwright-cli -s=cbbranches close
playwright-cli -s=cbrun open about:blank
playwright-cli -s=cbrun run-code --filename=tests/todo-runs.js
playwright-cli -s=cbrun close
playwright-cli -s=cbthreads open about:blank
playwright-cli -s=cbthreads run-code --filename=tests/todo-threads.js
playwright-cli -s=cbthreads close
playwright-cli -s=cbquestions open about:blank
playwright-cli -s=cbquestions run-code --filename=tests/questions.js
playwright-cli -s=cbquestions close
playwright-cli -s=cbattach open about:blank
playwright-cli -s=cbattach run-code --filename=tests/attachments.js
playwright-cli -s=cbattach close
playwright-cli -s=cbimage open about:blank
playwright-cli -s=cbimage run-code --filename=tests/history-images.js
playwright-cli -s=cbimage close
playwright-cli -s=cbmention open about:blank
playwright-cli -s=cbmention run-code --filename=tests/mentions.js
playwright-cli -s=cbmention close
playwright-cli -s=cbvirtual open about:blank
playwright-cli -s=cbvirtual run-code --filename=tests/virtual.js
playwright-cli -s=cbvirtual close
playwright-cli -s=cbsettings open about:blank
playwright-cli -s=cbsettings run-code --filename=tests/settings.js
playwright-cli -s=cbsettings close
playwright-cli -s=cbupdates open about:blank
playwright-cli -s=cbupdates run-code --filename=tests/updates.js
playwright-cli -s=cbupdates close
playwright-cli -s=cbaccents open about:blank
playwright-cli -s=cbaccents run-code --filename=tests/accents.js
playwright-cli -s=cbaccents close
playwright-cli -s=cbquota open about:blank
playwright-cli -s=cbquota run-code --filename=tests/quota.js
playwright-cli -s=cbquota close
```

测试截图保存在 `build` 目录，包括 `panel-test.png`、`groups-test.png` 和 `group-editor.png`。测试数据不打包进桌面版。
