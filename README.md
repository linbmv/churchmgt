# PACAMS

泛亚基督徒聚会管理系统（Pan-Asia Christian Assembly Management System）是面向教会管理者、小组长与成员的聚会和联系人管理系统。项目采用 pnpm monorepo，前后端应用位于 `apps/`，共享类型、DTO 与业务常量位于 `packages/shared/`。

## 环境要求

- Node.js 20 或更高版本
- pnpm 10

## 本地开发

安装依赖：

```bash
pnpm install
```

复制环境变量模板并按本地环境填写：

```bash
cp .env.example .env
```

启动所有包含 `dev` 脚本的 workspace 应用：

```bash
pnpm dev
```

执行全仓类型检查：

```bash
pnpm -r typecheck
```
