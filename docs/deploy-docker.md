# Docker 部署手册（教会管理系统 PACAMS）

> 面向非技术人员。整个过程约 15 分钟，只需要会复制粘贴命令。
> 适用环境：一台安装了 Linux 的服务器（VPS 或局域网电脑），内存 ≥ 2GB。

> ⚠️ **HTTPS 是必选，不是可选。** 系统里有会众的电话、地址等个人资料，
> 登录令牌也经浏览器传输。明文 HTTP 在公网等于裸奔。默认配置只把 web
> 绑在本机 `127.0.0.1:8080`，由 Caddy 在前面做 HTTPS 对外（见第五步）。
> 明文 HTTP 只允许本机试用，**切勿把 8080 端口直接暴露到公网**。

## 第一步：安装 Docker

以 Debian/Ubuntu 为例，登录服务器后逐行执行：

```bash
curl -fsSL https://get.docker.com | sh
sudo systemctl enable --now docker
```

验证：`docker compose version` 能输出版本号即成功。

## 第二步：获取代码并配置

```bash
git clone <本仓库地址> pacams && cd pacams
cp .env.production.example .env
```

编辑 `.env`（`nano .env`），把"必填"项填上：

```bash
# 生成随机密码的命令（每个必填项执行一次，分别粘贴）：
openssl rand -base64 24
```

- `POSTGRES_PASSWORD`：数据库密码
- `JWT_SECRET`：登录令牌密钥
- `SEED_ADMIN_PHONE`：**初始超级管理员的手机号**（就是登录账号）。
  不填则不创建管理员、无人能登录；切勿把真实号码提交到代码仓库。
- `SEED_ADMIN_PASSWORD`（可选）：初始密码，至少 12 位。不填则随机生成
  并在 api 日志打印一次（见第四步，登录后须清除日志）。
- `BACKUP_PASSPHRASE`：备份加密口令 —— **抄写到纸上另行保存**，数据库恢复必须用到，丢了备份就无法解开！

## 第三步：一条命令启动

```bash
docker compose up -d --build
```

首次会构建镜像（约 3-5 分钟）。启动时 api 服务会自动建表（迁移），
并按 `SEED_ADMIN_PHONE` 创建初始管理员（已存在则跳过）。

## 第四步：获取初始管理员密码并登录

若 `.env` 已填 `SEED_ADMIN_PASSWORD`，直接用它登录。若没填，随机密码
只在日志里打印一次：

```bash
docker compose logs api | grep -A 2 "super admin"
```

会看到类似：

```
[seed] Initial super admin created (88****78).
[seed] Initial super admin password (shown once): xxxxxxxxxxxx
```

抄下密码后**立即清除容器日志**（例如 `docker compose down && docker compose up -d`，
或按你的日志轮转策略清理），不要让初始密码长期留在日志里。

先在本机验证能打开：`curl -I http://127.0.0.1:8080`。正式登录请走
第五步的 HTTPS 地址。用 `SEED_ADMIN_PHONE` 和初始密码登录，系统会
**强制要求修改密码**，改完后还会要求**绑定二步验证（MFA）**：
用手机上的验证器 App（如 Google Authenticator / Aegis）扫码，输入 6 位数字完成绑定。

## 第五步：启用 HTTPS（必选，Caddy 默认路径）

需要一个域名指向这台服务器。安装 Caddy：

```bash
sudo apt install -y caddy
```

编辑 `/etc/caddy/Caddyfile`：

```
你的域名.com {
    reverse_proxy 127.0.0.1:8080
}
```

同时把 `.env` 里的 `TRUST_PROXY` 改为 `2`（Caddy + web/nginx 两层代理，
这样登录限流与审计日志记录的是真实访客 IP），然后重启 api：

```bash
docker compose up -d api
sudo systemctl restart caddy
```

之后用 `https://你的域名.com` 访问，证书自动申请续期。确认 HTTPS
正常后，可按 `apps/web/nginx.conf` 注释启用 HSTS 响应头再重建 web。

> 仅本机/局域网试用、暂时没有域名时：把 `.env` 的 `WEB_BIND` 改为
> `0.0.0.0` 即可用 `http://服务器IP:8080` 访问。**这只是试用**，
> 明文传输登录令牌与个人资料，不要录入真实会众数据，不要暴露公网。

到这里部署完成。

## 日常运维速查

| 操作 | 命令 |
|------|------|
| 查看服务状态 | `docker compose ps` |
| 查看日志 | `docker compose logs -f api` |
| 重启 | `docker compose restart` |
| 停止 | `docker compose down`（数据不会丢） |
| 升级到新版本 | `git pull && docker compose up -d --build`（自动执行新迁移） |
| 手动立即备份 | `docker compose exec backup sh -c 'kill -ALRM 1' \|\| docker compose restart backup` |

备份文件在项目目录的 `backups/` 下：`daily/` 保留最近 30 天，`monthly/` 保留最近 12 个月，均已加密。
**请定期把 `backups/` 目录复制到另一台电脑或 U 盘**（异地备份）。

> ⚠️ 系统内「数据备份」页的**全量备份下载是未加密的 gzip**（与定时
> 加密备份不同）：下载文件即全库明文。只在可信电脑上下载，存入加密
> 磁盘/保险库，用完删除，不要经聊天软件或普通邮箱转发。

## 常见问题

- **打不开网页**：`docker compose ps` 看 web/api 是否 `healthy`；确认
  Caddy 已启动且域名解析到本机；本机先 `curl -I http://127.0.0.1:8080`。
- **登录页提示尝试过多（429）**：登录/MFA/改密有失败限流锁定，等待
  提示时间后再试；确认不是有人在猜密码。
- **忘记管理员密码**：需要技术人员进入数据库重置，或用备份恢复（见 `docs/restore-drill.md`）。
- **磁盘满**：优先清理 `backups/daily/` 中的旧备份，并检查 `docker system df`。
