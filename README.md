# 修仙（xiuxian）

一款 Android 优先、竖屏的放置修仙游戏。目标是可上架、可给多人玩的完整版本：Godot 客户端、后台管理、后端接口和 PostgreSQL。详见 ADR-0006。后续开发以 `docs/roadmap/` 为准。已发布的 `0.6.x` 客户端仍有本地结算；新版本改为只展示服务器结果。首个可玩闭环是：

`挂机获得修为 → 突破境界 → 提高修炼效率`

当前已完成第一条修为闭环，并按 ADR-0003 打开历练第二条循环：挂机打怪、行囊、五槽五品质装备、黄玄地天功法、设置。`0.1.4` 润色了主界面。`0.1.6` 把修为挂机和历练挂机串到同一次离线结算。`0.1.7` 改用系统 PackageInstaller 会话覆盖安装。`0.1.8` 用来验证从 `0.1.7` 热更覆盖。数值仍是示意表。

## 当前版本

- 应用名：修仙
- Android 包名：`com.micjason.xiuxian`
- 本机客户端工程版本见 `game/project.godot`（当前 `0.18.30`）。战斗评分、演出和境界曲线见 ADR-0009。本机开发见 `docs/operations/local-dev.md`。
- 首次安装测试包：`builds/development/0.1.0/xiuxian.apk`
- 公开更新页：`https://github.com/micjason/xiuxian-releases/releases/latest`
- `0.1.3` 及更早的清单：`https://cdn.jsdelivr.net/gh/micjason/xiuxian-releases@main/update.json`
- `0.1.4` 起的清单：`https://cdn.jsdelivr.net/gh/micjason/xiuxian-releases@latest/update.json`
- 更新流程：启动检查 → 提示 → 下载 → 安全校验 → Android 系统确认覆盖安装

Android 不允许普通应用静默覆盖安装，下载完成后必须由用户在系统页面确认。

## 固定环境

- Godot：4.7.2 stable
- Godot 命令：`/Volumes/kaixia/GodotDev/bin/godot`
- 仓库：`/Volumes/kaixia/projects/xiuxian`
- Godot 工程根目录：`game/`
- 本项目 Android 工具：`/Volumes/kaixia/GodotDev/xiuxian/android`
- 首发平台：Android
- 脚本语言：强类型 GDScript

启动开发前必须确认外接硬盘挂载在 `/Volumes/kaixia`，Godot 运行期间不得拔盘。

## 目录职责

- `.cursor/rules/`：长期生效、按文件范围加载的项目约束。
- `.cursor/skills/`：可重复调用的设计、实现、验证和发布流程。
- `game/`：Godot 可导入的运行时工程；只放游戏真正需要的文件。
- `content-source/`：PSD、工程源文件、未筛选音视频等原始素材，Godot 不扫描。
- `docs/`：产品、架构、美术、运营和 ADR 决策记录。
- `docs/roadmap/`：后续开发的评审、规格、任务和执行规范。实现以这里为准。
- `tools/`：自动化与校验工具。
- `backend/`：已可运行的玩家接口、结算和发布。本机用 Docker 起数据库，见 `docs/operations/local-dev.md`。
- `admin/`：已可运行的 Vue 3 管理页面，开发时代理到本机后端。
- `docs/changes/`：较大改动按日期目录写记录。
- `builds/`：本机构建产物，不进入 Git。

## 协作原则

1. AI 可在已确认范围内自主修改、验证并按里程碑提交。
2. 产品范围变化、破坏性数据迁移、发布和密钥操作必须先确认。
3. 每项功能先写验收标准，再实现，再运行与风险相匹配的验证。
4. 大型二进制文件按 `.gitattributes` 使用 Git LFS；密钥、签名文件和构建产物不得提交。
5. 重要技术决定写入 `docs/decisions/`，不要只保留在聊天记录中。
6. 绝不修改或删除已有 Android/iOS 项目、SDK、证书和配置；本项目工具使用外接盘独立路径。

详细边界见 `docs/product/mvp-scope.md`，更新测试步骤见
`docs/operations/android-update-demo.md`，开发时遵循 `.cursor/rules/`。
