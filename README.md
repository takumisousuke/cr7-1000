# C罗千球网站 · 部署与更新说明

一个纯静态网站：追踪 C 罗正式比赛进球冲向 1000 球，含逐球记录、生涯分布、接下来的赛程和 38 座团队奖杯（媒体口径）。

## 架构

```
VPS（定时任务）                    GitHub 仓库                 Cloudflare Pages
update_data.py 抓维基进球表  ──►  data.json 有变化才提交推送  ──►  自动重新部署
                                  index.html / styles.css / app.js   *.pages.dev（HTTPS）
```

- 网站本体托管在 Cloudflare Pages，免费、自带 HTTPS 和 `*.pages.dev` 二级域名，不需要买域名。
- VPS 只负责每天跑一次更新脚本；网站不跑在 VPS 上，不暴露 VPS 的 IP。
- 没有构建步骤：仓库根目录就是网站根目录。

## 第一步：把文件放进 GitHub 仓库

1. 在 GitHub 新建一个仓库（例如 `cr7-1000`），Public 或 Private 都可以（Private 时 Cloudflare 连接时授权该仓库即可）。
2. 把本目录所有文件（`index.html`、`styles.css`、`app.js`、`data.json`、`update_data.py`、`README.md`、`.gitignore`、`wrangler.jsonc`、`.assetsignore` 和整个 `assets/` 照片文件夹）提交到仓库 `main` 分支。可以用 GitHub 网页的 Upload files（`assets/` 文件夹可整文件夹拖进去），也可以在自己电脑上：

```bash
cd cr7-1000-site
git init -b main
git add .
git commit -m "C罗千球网站初版"
git remote add origin https://github.com/<你的用户名>/<仓库名>.git
git push -u origin main
```

## 第二步：连接 Cloudflare Pages

1. 登录 Cloudflare 控制台 → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**。
2. 授权 GitHub，选择刚才的仓库。
3. 构建设置：
   - Framework preset：**None**
   - Build command：**留空**（没有构建步骤）
   - Build output directory：**/**（仓库根目录）
   - Production branch：**main**
4. 点 **Save and Deploy**。完成后会得到一个 `https://<项目名>.pages.dev` 地址，这就是公开网站。
5. 之后每次向 `main` 分支 push，Cloudflare 会自动重新部署，一般一分钟内生效。

## 第三步：VPS 定时更新数据

更新脚本 `update_data.py` 只用 Python 3 标准库，Debian 自带 Python 即可，不需要装任何包。它从维基百科「List of senior career goals by Cristiano Ronaldo」抓进球表，校验通过（编号连续、日期可解析、总数不减少）且数据有变化时才改写 `data.json`；任何一步失败都不会动原文件，并以非零状态退出。赛程只会自动删掉已过去的比赛，不会自己编新赛程——新赛程需要手动编辑 `data.json` 的 `fixtures` 数组后提交。奖杯数据同样是手动维护。

### 3.1 在 VPS 上克隆仓库

```bash
cd ~
git clone https://github.com/<你的用户名>/<仓库名>.git cr7-1000-site
cd cr7-1000-site
python3 update_data.py --dry-run   # 先试跑：只解析报告，不写文件
```

试跑应输出解析到的进球总数（当前 992）和最新一球信息。

### 3.2 给 VPS 一个只能写这个仓库的令牌

脚本更新完 `data.json` 后需要 push 回 GitHub，这一步用一个权限最小的令牌：

1. GitHub → Settings → Developer settings → **Fine-grained tokens** → Generate new token。
2. Repository access 选 **Only select repositories**，只选这个仓库。
3. Permissions 里只给 **Contents: Read and write**，其余不给。
4. 生成后把令牌只保存在 VPS 上（例如第一次 push 时输入并让 git 记住），**不要发到聊天里，不要写进仓库任何文件**：

```bash
git config --global credential.helper store
git config --global user.name "cr7-updater"
git config --global user.email "<你的邮箱>"
```

第一次手动 push 时按提示输入 GitHub 用户名和令牌（密码处填令牌），之后 git 会从 `~/.git-credentials` 读取。把该文件权限收紧：

```bash
chmod 600 ~/.git-credentials
```

### 3.3 更新并推送的包装脚本

在仓库目录旁建一个 `~/cr7-update.sh`：

```bash
#!/bin/bash
set -e
cd ~/cr7-1000-site
git pull --ff-only
python3 update_data.py
if ! git diff --quiet data.json; then
  git add data.json
  git commit -m "data: 自动更新进球数据 $(date +%F)"
  git push
fi
```

```bash
chmod +x ~/cr7-update.sh
~/cr7-update.sh   # 手动跑一次验证全流程
```

没进球的日子脚本输出 `no change`，不会产生提交，网站也不会重复部署。

### 3.4 设置 cron 每天自动跑

```bash
crontab -e
```

加一行（每天凌晨 4:23 跑，避开整点；时间按 VPS 系统时区）：

```cron
23 4 * * * /root/cr7-update.sh >> /root/cr7-update.log 2>&1
```

路径按你的实际用户目录改（root 是 `/root`，普通用户是 `/home/<用户名>`）。日志在 `~/cr7-update.log`，出问题先看它。

## 本地预览

不要直接双击打开 `index.html`（浏览器会拦截读取 `data.json`）。在目录里起一个本地服务器：

```bash
cd cr7-1000-site
python3 -m http.server 8000
```

浏览器打开 http://localhost:8000 。

## VPS 到期后（2027-01-24）

- **网站不会消失**：它托管在 Cloudflare Pages，和 VPS 无关，`*.pages.dev` 地址继续可访问。
- **数据会停在最后一次更新**：VPS 到期后没人跑更新脚本，进球数不再自动增加，直到把更新任务搬到别处。
- 搬家很简单：在任何一台能联网的机器（新 VPS、家里软路由、自己的电脑）上重复第三步即可，仓库和网站都不用动。
- 到期前记得在 GitHub 把那个 fine-grained token **撤销（Revoke）**，避免令牌留在已退租的机器上；新机器上重新生成一个。

## 数据口径

- 进球：维基百科正式比赛进球表（senior career goals），含国家队。
- 奖杯：媒体口径 38 座团队奖杯，含阿拉伯俱乐部冠军杯，以及 2008 社区盾、2016 欧洲超级杯两座因伤未出场但被媒体计入的冠军；按出场口径（维基/SI）为 36 座。页面上已注明。

## 插画说明

`assets/` 里的 8 张图（顶部大图 + 七个生涯阶段）均为 AI 生成的原创漫画风格插画，并非照片；画面以球衣颜色与号码区分阶段（葡萄牙体育 28 号，其余 7 号），不含任何俱乐部队徽、赞助商标志或品牌文字。页脚也有同样的说明。

| 文件 | 用途 | 画面 |
| --- | --- | --- |
| `assets/hero.jpg` | 顶部大图 | 红色国家队球衣标志性庆祝跳跃 |
| `assets/stage-sporting.jpg` | 葡萄牙体育 | 绿白横条球衣 28 号，少年带球 |
| `assets/stage-manutd1.jpg` | 曼联一期 | 红色球衣 7 号，踩单车过人 |
| `assets/stage-realmadrid.jpg` | 皇家马德里 | 白色球衣 7 号，倒钩射门 |
| `assets/stage-juventus.jpg` | 尤文图斯 | 黑白竖条球衣 7 号，跃起头球 |
| `assets/stage-manutd2.jpg` | 曼联二期 | 红色球衣 7 号，张开双臂迎向看台 |
| `assets/stage-alnassr.jpg` | 利雅得胜利 | 黄色蓝边球衣 7 号，夜场庆祝 |
| `assets/stage-portugal.jpg` | 葡萄牙 | 红色国家队球衣 7 号，高举奖杯 |

`wrangler.jsonc` 的 assets 目录是仓库根目录（`.`），`assets/` 会随站点一起部署；`.assetsignore` 只排除 README、更新脚本和配置文件，不排除 `assets/`。

## 多语言

网站支持 8 种语言，右上角下拉切换，选择会保存在浏览器（localStorage `cr7-lang`）；首次访问按浏览器语言自动匹配（繁体地区 `zh-TW/zh-HK` 显示繁體中文，其余中文显示简体中文），匹配不到默认简体中文。

| 代码 | 语言 | 方向 |
| --- | --- | --- |
| `zh-Hans` | 简体中文（默认） | LTR |
| `zh-Hant` | 繁體中文 | LTR |
| `en` | English | LTR |
| `ja` | 日本語 | LTR |
| `es` | Español | LTR |
| `pt` | Português | LTR |
| `it` | Italiano | LTR |
| `ar` | العربية（阿拉伯语） | RTL，整站镜像排版 |

- 全部界面文字、阶段/球队名、奖杯赛事名与故事短注、赛程对手与赛事名、决赛比分术语均已翻译；逐球记录里的赛事名、对手名、球场名为英文专有名词，按惯例保留原文。
- 日期按语言本地化格式显示；数字（含阿拉伯语）统一用西文数字，避免比分和球号混淆。
- 阿拉伯语自动切换 `dir="rtl"`：布局镜像、进度条方向反转、弹窗上一座/下一座箭头与键盘左右键随方向翻转，比分用 `dir="ltr"` 隔离防乱序；阿拉伯文字距强制归零防断字。
- 字典在 `i18n.js`（纯静态、无依赖，`data.json` 不受影响，VPS 更新脚本照常工作）。

### 新增一种语言

1. 在 `i18n.js` 的 `LANGS` 数组加一项：`{ code, name（母语名）, locale, dir }`。
2. 在 `UI` 里复制一份现有语言对象并逐条翻译（键必须齐全，缺键自动回退简体中文）。
3. 在 `TEAMS` / `STAGES` / `ALTS` / `TROPHY_COMPS` / `FIXTURE_COMPS` / `FIXTURE_OPPONENTS` / `SCORE_TERMS` / `NOTES` 每行补上该语言代码的译文。
4. `app.js`、`index.html` 无需改动；刷新页面后下拉里即出现新语言。RTL 语言把 `dir` 设为 `'rtl'` 即可。
