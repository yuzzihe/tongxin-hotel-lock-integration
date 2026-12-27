# Issue #1 · R1422 离线回归与定位

正常预览的两个入口均收到 `prepared` 和 `executionEnabled=false`。页面只显示禁用按钮，确认请求和宿主预约各 **0 次**。单独调用原宿主时，每组都实际进入 `prepare` **1 次** 并拒绝。两种结果来自不同测试。

另有一个更早的停止点。原只读入口不接收入住保存请求，无法凭这套配置完成新入住。下文将只读拒绝与**合成的入住保存回执**分开记录。

## 复跑

固定父基线为 `3fdd91bee2fa18fcca4685d0f12166bdb0d8816c`。检出含本目录的 PR 分支，在仓库根目录使用 Node.js 24.24.0，无需安装包。

```sh
node R1422/issue-1/verify.mjs
```

[verify.mjs](verify.mjs) 校验原始清单摘要，只复制清单中的 203 个文件和三个回归脚本到两个独立临时目录。每轮在运行前后逐文件校验，两次标准输出按 LF 归一后逐字节比较。输出含每轮摘要和一份完整的相同结果，见 [evidence.txt](evidence.txt)。警告和进程号在标准错误流中，不参与比较。

实际另用两份独立的干净 Git 检出，各执行以下步骤。两份初始 `git status --porcelain` 均为空，补丁验证在基线测试完成后才做。

```sh
cd R1422
sha256sum --strict -c SHA256SUMS
mkdir -p "${PWD#/}"
node --experimental-transform-types repro.mjs
node history.mjs
node --experimental-transform-types issue-1/replay.mjs
sha256sum --strict -c SHA256SUMS
```

上面是 Linux 命令。`repro.mjs:109` 用 `.pathname.slice(1)` 移除了 POSIX 绝对路径的首个斜杠。直接复跑两次都在创建临时日志时报 `ENOENT`。在 R1422 下预建相应空父目录后原命令通过，无需改动基线。手工复跑应使用临时检出，日志留在其中。Windows 不执行这条 `mkdir`。本次证据来自 Linux，未在原生 Windows 验证。

## 测试边界

- [page.mjs](page.mjs) 读取原 `index.html`，完整运行 `software-connection.js` 与 `product-login.js`。小型 DOM 替身从页面生成的 HTML 查找控件，以 EventTarget 分派提交和点击，等待原处理器结束。未直接设置发卡状态，未直接调用准备函数。覆盖事件逻辑，不覆盖浏览器排版、真实账号登录或设备。
- [offline.mjs](offline.mjs) 模拟就绪、员工登录、房态、侧栏待核实列表、SQL、选机和证据来源。通过原 `createOriginalProductServer`、`previewOnly`、`scopedHandler`、`createTongxinProductApp`、`createRoomPolicyPreparationPort` 和临时 `journal` 跑预览。前台 HTTP 仅允许本地预览及只读拒绝对照，拒绝重定向。其他依赖设为计数后立即抛错，另断言计数为零。两轮验证器本地跟踪的 22 次监听与 22 次连接均在 `127.0.0.1`。
- [replay.mjs](replay.mjs) 固定时钟为 `1800000000000`。每例独立构造房态、会话、端口、日志、回环服务器和页面。两入口共用合成房间 101、版本 1、同一住单和同一离店时刻。页面请求号按序生成，服务端随机编号不进入输出。不运行 `startup.mjs`，不接真实设备、厂家、数据库或写卡服务。

## 页面入口和首个停止位置

下述源文件以 `R1422/local/local-only-R538/` 为根。页面行号均指 [software-connection.js](../local/local-only-R538/候选只读副本/web/software-connection.js)，应用源码位于 `候选只读副本/app/src/`。

1. **入住**。394、405 行创建并绑定入住按钮，535–570 行打开登记、校验表单、提交保存。保留原 `previewOnly.mjs:4–7` 时，`query-only.mjs:4–8` 对 `POST frontdesk/transition` 返回 403，尚未进入业务处理器。仅在独立的合成回执场景中，页面收到模拟事件号后按 572–595 行重新取房态，核对版本、状态、住客和时间。596–604、635–637 行创建入住发卡区并解锁重绘。
2. **房态**。394、409 行绑定在住房的发卡按钮。1604–1620 行读取现有住单并打开对话框。没有入住保存请求。
3. **共用预览**。1446、1350、1362 行绘制并绑定准备按钮。1370–1379 行核对页面上下文并发请求。`api/server.ts:648–653` 进入 `application/tongxinCardDesk.ts:68–98`，其中 97 行明确返回 `executionEnabled:false`。页面 1379–1382 行校验并重绘。两入口都在 **1349 行**显示无操作 ID 的禁用确认按钮，没有确认复选框，1352–1360 行未绑定确认处理器。1387 行是额外保护，本轮未执行到它。未调用确认接口、读卡、宿主预约或写卡。

每组只改变表内所列条件。除入口对比外，入住组与模拟保存成功的入住基准比，房态组与房态基准比。表中次数依次为入住保存、房态读取、预览、证据准备、宿主预约。预期与实测一致。

| 入口与变量 | 次数 | 首个停止点或可观测结果 |
|---|---|---|
| 入住，原只读路由 | 1/1/0/0/0 | `query_only_route_disabled`，未生成准备按钮 |
| 入住，模拟回执后版本不增长 | 1/2/0/0/0 | 页面 595、607–613，读回不符，留待核对 |
| 入住，模拟回执及匹配读回 | 1/2/1/1/0 | HTTP 200，确认禁用 |
| 房态，原在住记录 | 0/1/1/1/0 | HTTP 200，确认禁用 |
| 入住或房态，仅将回执离店时间加 1 毫秒 | 同各自基准 | 服务端已准备，页面 1378 拒收，未生成确认控件 |
| 房态，缺证据端口 | 0/1/1/0/0 | `tongxinCardDesk.ts:71` 的 `evidence_source_not_configured` 在 `server.ts:653` 映射为 `trusted_room_policy_sources_unavailable` |
| 房态，后台没有有效住单 | 0/1/1/0/0 | `tongxinCardDesk.ts:43–46` 的 `not_checked_in` |
| 房态，员工无发卡权限 | 0/1/1/0/0 | `application/authorizeRoomCard.ts:47–49` 的 `op_not_permitted` |
| 房态，后台版本变为 2 | 0/1/1/0/0 | `tongxinCardDesk.ts:78` 的 `evidence_context_changed` |

成功预览每次读取会话 2 次，角色和房间各 6 次，住单 4 次。模拟会话更新时间与记审计各 1 次。选机、端口准备、模拟映射、证据、日志登记和复核各 1 次，时效核对 4 次。逐项数据见 `calls`，禁止调用项见 `forbidden`。模拟映射 `calls.mapping` 和独立宿主的真实映射依赖 `forbidden.mapping` 分列。

## 宿主独立对照和历史判重

通过 `原软件实际发卡运行组合_待审核_20261218.mjs:145` 的 `issueHostFactory` 取得原适配器。`延迟准备读卡发卡桥_隔离草案_20261217.mjs:14–17` 调用 `真实厂家发卡组合_待审核_20261218.mjs:13–14` 的会话入口。三组均在原运行组合 106–107 行停止。中间组只用于拆开两个配置差异。未修改任何判断。

| 仅隔离替身的 bindingOnly / allowPhysicalExecution | prepare 次数 | 首个拒绝 | 外部调用 |
|---|---:|---|---:|
| true / false | 1 | physical-card-execution-disabled | 0 |
| false / false | 1 | physical-card-execution-disabled | 0 |
| false / true | 1 | prewrite-scope-contract-unverified-no-send | 0 |

上述拒绝符合固定基线。没有实际进入厂家会话、预约落库或写卡，无法据此判断现场依赖是否可用。`history.mjs:11–19` 单独调用 `同op预约创建端口_待审核_20261218.mjs:104–112`，九组通过，包含四种历史状态、不同酒店或住单及查询异常。历史测试不属于页面链路。

## 两处错误提示的失败回归及独立补丁

先提交测试，再提供 [messages.patch](messages.patch)。原文件 336 行把只读入口的拒绝归因于员工权限，202 行把住单版本冲突也显示为账号没有权限。两者均有真实的原接口拒绝响应。**补丁独立存放**，仅为这两种返回值增加提示。未应用到原始 203 个文件，未开放任何操作。

在一个单独的 PR 检出根目录依次运行。第一条应因两处提示失败，最后一条应通过。

```sh
node --experimental-transform-types R1422/issue-1/replay.mjs --check-messages
git apply --check R1422/issue-1/messages.patch
git apply R1422/issue-1/messages.patch
node --experimental-transform-types R1422/issue-1/replay.mjs --check-messages
```

两份检出各完成一次先失败后通过的对照。比较 13 条 JSON 记录，仅 `checkin/readonly` 与 `room/stale` 的 `message` 改变。HTTP 状态、业务错误码、确认状态和所有调用次数相同。真正的员工权限不足仍提示无发卡权限。原版及补丁结果摘录见 [evidence.txt](evidence.txt)。
