# Issue #1 双入口离线复现结果

源码基线 3fdd91bee2fa18fcca4685d0f12166bdb0d8816c。测试文件放在该提交的 R1422 目录中。Node 24.24.0，Playwright 1.62.1，Chromium headless shell 1208。测试机已有浏览器及 Playwright。可通过 PLAYWRIGHT_MODULE 指向本机 Playwright 模块，CHROMIUM_PATH 指向对应浏览器可执行文件。两份干净目录分别执行

    node --experimental-transform-types check.mjs
    node history.mjs

第一条命令标准输出在两份目录的 SHA256 一致，4C966A8DF12998D8E7D65DDCB71EF048C02FB827583D7658CCCEBE7781BD3DAA。第二条命令在原基线验证9项历史判重断言。示例不使用生产资源。

| 场景 | 唯一变化 | 预期及实测 | 首个停止点 |
|---|---|---|---|
| 入住 | 从可售房提交入住，模拟保存与回查 | transition 1、rooms 1、evidence-preview 1、evidence-confirm 0、宿主0 | software-connection.js 1349，确认禁用 |
| 房态 | 从同一在住房直接点发卡 | transition 0、rooms 0、evidence-preview 1、evidence-confirm 0、宿主0 | 同上 |
| 独立宿主只读 | bindingOnly=true，allowPhysicalExecution=false | prepare 1，physical-card-execution-disabled，外部依赖0 | 原软件实际发卡运行组合_待审核_20261218.mjs 107 |
| 独立宿主模拟执行 | bindingOnly=false，allowPhysicalExecution=true | prepare 1，prewrite-scope-contract-unverified-no-send，外部依赖0 | 同文件106–107 |

前两项使用浏览器 DOM 与原房态渲染、入住、发卡及预览处理器，执行按钮 click()。模拟登录状态、页面外壳和外围挂载。保存、房态查询为合成回包，预览走本机回环 HTTP 和原服务端路由，数据层与硬件为替身。禁用按钮调用 click() 后无确认请求。独立宿主测试直接调用 prepare，未从前台进入。两组反例分别核对离店时间差1毫秒及同住单历史记录。真实设备、厂家、真实数据库和写卡调用均为0。未判定预期禁用为缺陷，未提交业务改动。
