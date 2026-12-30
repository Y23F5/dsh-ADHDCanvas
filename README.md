# dsh-ADHDCanvas · 对话画布

在 DeepSeek Harness Desktop 里从原句分支追问，把两条思路汇成一个新问题，再把读懂的解释带回原句旁。

[**下载安装包**](https://github.com/Y23F5/dsh-ADHDCanvas/releases)　·　DSH Desktop 0.4.x

![一句关于散射的解释引出天空和日落两条追问，随后合并提问（操作示意）](./media/overview.svg)

[打开画布](#打开画布)　·　[两条追问如何汇合](#两条追问如何汇合)　·　[回到原文](#回到原文)　·　[MIT](./LICENSE)

## 打开画布

从 DSH 侧栏进入 **Canvas**，或在会话顶部点 **在 Canvas 中打开**。已经读到某一轮回答时，点回答下方的 **在画布中定位** 就能直接跳过去。

<details>
<summary>在 DSH Desktop 中安装</summary>

适用范围为 DSH `>=0.4.0-rc.1 <0.5.0-0`。

在 [Releases](https://github.com/Y23F5/dsh-ADHDCanvas/releases) 找到 `dsh-adhdcanvas.tgz`，右键复制下载链接，在 Desktop 的 **插件 → 添加插件** 中粘贴并确认。若已下载到电脑，也可以粘贴文件的完整路径。

用命令行安装时，先初始化 Desktop 并从应用菜单退出，在下载目录中运行以下命令，再重新打开 Desktop。

```powershell
dsh plugin --profile desktop add .\dsh-adhdcanvas.tgz
```

Windows 终端找不到 `dsh` 时，可改用 Desktop 安装目录下的 `resources\runtime\cli\bin\dsh.cmd`。参见 [Desktop 插件管理说明](https://github.com/deepseek-ai/deepseek-harness/blob/master/apps/desktop/README.zh.md)。

</details>

## 两条追问如何汇合

你问「为什么天空是蓝色的？」回答里有一句「波长越短，散射越强」。这句话让你想到了两个问题。

1. **从原句追问**　在对话里选中这句话，点 **分支提问**。画布会在来源旁打开一份带引文的草稿。输入「那天空为什么不显紫色？」按 <kbd>Enter</kbd> 发送。
2. **回到岔路口**　回答完成后，点 **回到第 1 轮原句**。再选中这句话，点 **分支提问**，问「日落时太阳为什么发红？」
3. **一起问**　等两条回答都完成，按住 <kbd>Ctrl</kbd> 依次点选两个节点，点 **合并提问**。试着问「能用同一张图解释这两个现象吗？」

第一次追问沿当前会话继续。回到已有后续的那一轮再问，DSH 会从那里另开分支，先前的问答也留在画布上。

先选的节点决定会话从哪一轮继续。合并时可以调整材料顺序。点引用旁的 **编辑** 修改引文，有划线的回答还可以选 **仅划线**。发送后，点新回答下方的 **材料** 回看出处。

## 回到原文

| 阅读时想做什么 | 怎么做 |
| --- | --- |
| 先把这段读完 | 选中一句，点 **稍后研究**。读完再打开画布里的 **待问**，带着原句继续提问。 |
| 留下一段解释 | 在画布的后续回答里选中解释，点 **带回原文**，勾选原句，点 **带回 1 处**。 |
| 顺着文章复习 | 点 **按原文阅读 → 只看我问过的地方**。追问、带回的解释和待问会按原文位置排列。 |

回到 DSH 对话，把鼠标停在原句的标记上就能预览旁注。点击标记可固定旁注，边看解释边读下文。

<details>
<summary>源码开发与打包检查</summary>

使用 Node.js 24，在插件的 `package.json` 所在目录运行以下命令。

```sh
npm ci --ignore-scripts
npm test
npm run build
```

开发构建会执行类型检查，并将客户端和宿主代码写入 `dist/`。安装包由 GitHub Actions 的 **Check plugin package** 工作流在托管运行器上构建并检查。

</details>
