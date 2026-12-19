# churchmgt / PACAMS — 施工规矩

本项目是新加坡泛亚基督徒聚会的管理系统（联系人/家庭/小组、聚会签到、探访跟进、排班、祷告、统计、通知、审计）。它是一个**教会产品**，不是 Tina，不是 AWCAIO。

## 身份隔离（防混淆）

- Tina 的宪章、授权分级、evidence 机械、双审重流程**不适用于本项目**。这里要的是安全、稳定、快。
- AWCAIO 的 WhatsApp 运行链（04:10 每日消息、23:35 西区统计）**永不因本项目改动而中断**；集成只走联邦 API，见审计报告 03。
- Rust contacts 线（`apps/api-rust`、rust-adapter）是 Tina 实验遗留，默认关闭、已冻结；未经主人裁决不启用、不扩建。
- 模型额度按项目分开记：churchmgt 的施工消耗不记 Tina 的账。

## 施工模式（混合模式，主人 2026-12-19 定）

- 安全修复类小而关键的工作：Muse 直接做，快且可核查。
- 大功能（账号管理、跟进管线等）：派 pi 施工，Muse 主控方向、审查、验收。
- pi-web 只是观察窗，不是真源。

## 真源与纪律

- **GitHub `linbmv/churchmgt` 是唯一代码真源。** 任何机器上的本地目录都只是工作副本；未推送的工作等于不存在。
- 所有改动走分支 + PR，Muse 验收后合并；不直接改 main（紧急安全修复除外，且事后补 PR 记录）。
- evidence/、REPORT、任务包不进仓库。
- 凭据不进代码、不进聊天；seed 超管只经 `SEED_ADMIN_PHONE` / `SEED_ADMIN_PASSWORD` 环境变量。
- 合并前验收：全仓 typecheck 通过、API 测试全过、密钥扫描干净。

## 技术约定

- pnpm monorepo（pnpm 10.24.0，Node ≥20）：`apps/api` Fastify + Drizzle + PostgreSQL RLS，`apps/web` Vue 双端（desktop/mobile），`packages/shared` 共享 DTO。
- 安全底线：argon2id、特权账号强制 MFA、敏感字段掩码 + reveal 审计、登录/MFA 限流、HTTPS 必选。
- 部署：Docker compose + Caddy HTTPS，web 只绑 127.0.0.1；备份加密、定期恢复演练。
