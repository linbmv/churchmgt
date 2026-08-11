# Docker 部署手册（教会管理系统 PACAMS）

> 面向非技术人员。整个过程约 15 分钟，只需要会复制粘贴命令。
> 适用环境：一台安装了 Linux 的服务器（VPS 或局域网电脑），内存 ≥ 2GB。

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

编辑 `.env`（`nano .env`），把三个"必填"项填上随机密码：

```bash
# 生成随机密码的命令（执行三次，分别粘贴到三个必填项）：
openssl rand -base64 24
```

- `POSTGRES_PASSWORD`：数据库密码
- `JWT_SECRET` / `JWT_REFRESH_SECRET`：登录令牌密钥（两个要不同）
- `BACKUP_PASSPHRASE`：备份加密口令 —— **抄写到纸上另行保存**，数据库恢复必须用到，丢了备份就无法解开！

`WEB_PORT` 是访问端口，默认 8080；想直接用 80 端口可复制
`docker-compose.override.yml.example` 为 `docker-compose.override.yml`。

## 第三步：一条命令启动

```bash
docker compose up -d --build
```

首次会构建镜像（约 3-5 分钟）。启动时 api 服务会自动建表（迁移）并创建初始管理员。

## 第四步：获取初始管理员密码并登录

```bash
docker compose logs api | grep -A 2 "super admin"
```

会看到类似：

```
Initial super admin phone: 88989678
Initial super admin password: xxxxxxxxxxxx
```

用浏览器打开 `http://服务器IP:8080`，用上面的手机号和密码登录。
系统会**强制要求修改密码**，改完后还会要求**绑定二步验证（MFA）**：
用手机上的验证器 App（如 Google Authenticator / Aegis）扫码，输入 6 位数字完成绑定。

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

## 启用 HTTPS（可选，有域名时推荐）

最简单方式是在前面加一个 Caddy：

```bash
sudo apt install -y caddy
```

编辑 `/etc/caddy/Caddyfile`：

```
你的域名.com {
    reverse_proxy 127.0.0.1:8080
}
```

`sudo systemctl restart caddy` 后即可用 `https://你的域名.com` 访问，证书自动申请续期。

## 常见问题

- **打不开网页**：`docker compose ps` 看 web/api 是否 `healthy`；云服务器检查安全组是否放行了 `WEB_PORT`。
- **忘记管理员密码**：需要技术人员进入数据库重置，或用备份恢复（见 `docs/restore-drill.md`）。
- **磁盘满**：优先清理 `backups/daily/` 中的旧备份，并检查 `docker system df`。
