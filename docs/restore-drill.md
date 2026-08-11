# 数据库恢复演练手册（restore drill）

> 上线前必须完整演练一次；之后建议每季度演练一次。
> 前提：手上有 `backups/` 里的加密备份文件和 `.env` 中的 `BACKUP_PASSPHRASE`。

## 演练目标

从一份加密备份出发，在一个全新的数据库里恢复出全部数据，并确认能正常登录、看到联系人。

## 步骤

### 1. 选一份备份文件

```bash
ls -lt backups/daily/ | head
# 例如：backups/daily/pacams-20260811-030000.sql.gz.enc
BACKUP=backups/daily/pacams-20260811-030000.sql.gz.enc
```

### 2. 解密并解压（验证口令正确、文件完整）

```bash
openssl enc -d -aes-256-cbc -pbkdf2 -pass env:BACKUP_PASSPHRASE -in "$BACKUP" | gunzip > /tmp/restore.sql
head -5 /tmp/restore.sql   # 应看到 PostgreSQL dump 头部注释
```

（先 `export BACKUP_PASSPHRASE='你的口令'`；口令错误时 openssl 会报 bad decrypt。）

### 3. 恢复到临时数据库中验证（不影响线上）

```bash
docker compose exec -T postgres createdb -U pacams restore_drill
docker compose exec -T postgres psql -U pacams -d restore_drill -v ON_ERROR_STOP=1 < /tmp/restore.sql
# 抽查数据量：
docker compose exec postgres psql -U pacams -d restore_drill -c "select count(*) from people;"
docker compose exec postgres psql -U pacams -d restore_drill -c "select phone from user_accounts limit 3;"
```

数字与线上一致（或符合备份时点）即演练通过。清理临时库：

```bash
docker compose exec postgres dropdb -U pacams restore_drill
rm /tmp/restore.sql
```

### 4.（真实灾难时）整库恢复

**警告：以下操作会覆盖现有数据，仅在数据已损坏/丢失时执行。**

```bash
docker compose stop api backup                # 停掉写入方
docker compose exec postgres dropdb -U pacams pacams
docker compose exec postgres createdb -U pacams pacams
docker compose exec -T postgres psql -U pacams -d pacams -v ON_ERROR_STOP=1 < /tmp/restore.sql
docker compose start api backup
```

启动后 api 会自动补跑备份之后新增的迁移。用管理员账号登录抽查数据即可。

## 演练记录

| 日期 | 备份文件 | 结果 | 执行人 |
|------|----------|------|--------|
|      |          |      |        |
