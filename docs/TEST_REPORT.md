# 测试报告

## 第一阶段第一轮（2026-12-17，分支 fix/v2-phase1）

环境：隔离测试库（`init --mode seed`，临时目录），Chrome 158 headless（CDP 驱动），Node 24。

### 接口冒烟（全部通过，331 项）
| 脚本 | 结果 |
|---|---|
| smoke_aftersales | 20 项（新增：详情/列表带主责岗位） |
| smoke_delivery | 28 项 |
| smoke_finance | 31 项 |
| smoke_fixes | 16 项 |
| smoke_flow | 24 项 |
| smoke_hr | 20 项 |
| smoke_issues | 41 项 |
| smoke_messaging | 24 项 |
| smoke_orderflow | 17 项 |
| smoke_p0p1 | 51 项 |
| smoke_regress | 11 项 |
| smoke_stats | 12 项（新增：已收/未收随区间过滤、进场次数随区间过滤、员工行带 deleted 标记） |
| smoke_transfer | 24 项 |
| verify_perms | 12 项 |

### 真实浏览器验证（20 项全部通过）
| 编号 | 场景 | 结果 | 证据 |
|---|---|---|---|
| 1 | 老板登录、落在工作台 | 通过 | |
| 2 | 4.2 点「待办」切到待跟进/蓄水池视图，不再停在工作台 | 通过 | 01_warn_view.png |
| 3 | 4.3 2560 宽屏：工作台 max-width none、clientWidth 2309；统计页用满；管理页 1160 | 通过 | 02_home_2560.png |
| 4 | 4.4 统计关键四步：flex、宽 1055、四步各 264px、页面无 `.steps` 残留 | 通过 | 03_stats_steps.png |
| 5 | 4.6 售后列表显示主责岗位 | 通过 | 04_issues_position.png |
| 6 | 4.6 已删除员工业绩行 `deleted=true` 且显示「已离职」 | 通过 | 05_stats_deleted_mark.png |
| 7 | 4.6 成交金额全零时不渲染排名（空状态文案） | 通过 | 06_stats_zero_deal.png |
| 8 | 4.6 退出后回登录页，`#lgErr` 无「正在加载」 | 通过 | 07_after_logout.png |
| 9 | 4.6 退出后 `S.me={}`、权限 0、页签 home、视图清空 | 通过 | |
| 10 | 4.6 切换销售账号后落在工作台 | 通过 | |
| 11 | 销售导航不含「人事与设置」 | 通过 | |
| 12 | 销售 `go('admin')` 被导回工作台 | 通过 | |
| 13 | 4.6 无设置权限首页不出现「去 管理 → 系统设置」 | 通过 | |
| 14 | 4.6 手机端「更多」含退出登录 | 通过 | 08_mobile_more.png |

### 未覆盖
- 登录后页面耗时（性能目标第二十节）——需真实账号与约定网络，放到第八阶段
- 人事/交付线上自定义角色的实际权限——需线上库只读查询
