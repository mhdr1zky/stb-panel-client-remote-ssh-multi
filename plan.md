# STBPanel — Status Proyek & TODO (Handoff Sesi)

> **Catatan Ringkas untuk Sesi Baru:**
> Semua **Fase 1–4 + Multi-STB Fleet Control** sudah selesai diimplementasikan, lulus `npm.cmd run build`, smoke test `/api/health` & `/api/fleet/summary`, dan bersih dari password plaintext. Fokus sesi berikutnya adalah **uji coba langsung dengan STB real via browser** serta pengembangan opsional di bagian TODO.

---

## 1. Status Saat Ini

- **Terakhir Diperbarui:** 2026-12-31
- **Status Build:** `npm.cmd run build` **OK (exit code 0)** — backend `tsc` + frontend `vite build`
- **Smoke Test:** `GET http://127.0.0.1:4100/api/health` → `ok: true`, `GET /api/fleet/summary` → `[]`
- **Audit Keamanan:** Bersih (tidak ada password SSH plaintext di workspace; kredensial disimpan terenkripsi **AES-256-GCM** di `server/data/devices.json` + `server/data/.master.key` dan masuk `.gitignore`)
- **Environment Windows PowerShell:** Selalu gunakan `npm.cmd` (bukan `npm`, karena `npm.ps1` diblokir execution policy). Node v26.15.0 + `ssh2` sudah terverifikasi kompatibel. `ssh-keygen.exe` tersedia di `C:\WINDOWS\System32\OpenSSH\ssh-keygen.exe`.

### Cara Menjalankan
```powershell
npm.cmd run dev
```
- Backend SSH Bridge: `http://127.0.0.1:4100`
- Frontend UI: `http://localhost:5173`

---

## 2. Profil STB Target (Hasil Inspeksi Read-Only)
- **Hardware:** Amlogic Meson GXL (S905X) P212 — 4-core ARMv8 (`aarch64`)
- **OS:** Armbian OS 25.11.0 (Debian 12 Bookworm), kernel `5.15.196-ophub`
- **Memori & Disk:** RAM 1.8 GiB + ZRAM Swap 900 MiB, eMMC `/` 6.5 GB (terpakai **72%**), `/var/log` ZRAM 47 MB
- **Thermal & CPU:** `/sys/class/thermal/thermal_zone0` (~50°C idle), governor `ondemand`, `performance`, `schedutil`
- **Jaringan:** `eth0` (`192.168.1.12/24`), `tailscale0` (`100.120.144.81/32`), `wlan0` (DOWN), `docker0`
- **Stack Aktif:** Nginx (`aikey`, `default`, `saham`, `stb-hub`, `umpeg`), PHP 8.2-FPM, MariaDB (DB `dpuprkalsel_umpeg2026`), Docker, Samba, Rclone, Tailscale, vnStat 2.10, Cron, `pool-anything`, `aikey-bridge`

---

## 3. Checklist Selesai

### Fase 1 — MVP & Fondasi
- [x] Monorepo `server/` (Express + `ws` + `ssh2` + TypeScript) & `client/` (React + Vite + Tailwind v4)
- [x] Enkripsi kredensial lokal AES-256-GCM (`server/src/utils/crypto.ts`, `server/src/store/deviceStore.ts`)
- [x] Persistent SSH connection pool (`server/src/ssh/sshPool.ts`)
- [x] Collector metrik 1-command batch (`server/src/metrics/collector.ts`)
- [x] **Home Dashboard** (`HomePage.tsx`): 4 Ring Gauges, 4 counters (Nginx/MariaDB/Docker/Services), suhu SoC + CPU Governor Switcher, Quick Actions (*Drop Cache*, *Sync NTP*, *Restart Network*, *Reboot*, *Shutdown*), grafik live CPU/Temp & Network RX/TX, Pinned Services Grid, tabel Storage & ZRAM
- [x] **Services Manager** (`ServicesPage.tsx`): daftar `systemd`, search & filter, Pin/Unpin, Start/Stop/Restart, modal `journalctl` logs
- [x] **Interactive Web Terminal** (`TerminalPage.tsx`): `xterm.js` + WebSocket PTY

### Fase 2 — Website, Database & Network
- [x] **Websites (Nginx)** (`server/src/routes/nginx.ts`, `WebsitesPage.tsx`): list vhost, wizard tambah site (Reverse Proxy / PHP 8.2 / Static), toggle on/off, inline config editor (backup `.bak` + validasi `nginx -t` + rollback otomatis), hapus, test/reload, logs
- [x] **Databases (MariaDB)** (`server/src/routes/databases.ts`, `DatabasesPage.tsx`): list DB & users, buat DB + user opsional, 1-klik backup `.sql.gz` stream, import SQL, hapus DB (system DB diproteksi)
- [x] **Network & Cleanup** (`server/src/routes/networkStorage.ts`, `NetworkPage.tsx`): grafik bandwidth `vnStat` harian/bulanan, status peer `Tailscale`, analisis folder eMMC `/`, 1-klik safe cleanup (`apt_clean`, `apt_autoremove`, `journal_vacuum`, `docker_prune`, `tmp_clean`)

### Fase 3 — Files & Docker
- [x] **SFTP File Manager** (`server/src/routes/files.ts`, `FilesPage.tsx`): browse, shortcuts, upload (maks 10 MB), download stream, inline code editor (maks 2 MB), `mkdir`, buat file baru, rename, `chmod`, delete (system dir diproteksi)
- [x] **Docker Manager** (`server/src/routes/docker.ts`, `DockerPage.tsx`): auto-detect Docker, list containers + `docker stats`, Start/Stop/Restart/Remove, logs, list & hapus images

### Multi-STB Fleet Control & Setup Fleksibel
- [x] Store mendukung `group` dan `notes` + endpoint `POST /api/devices/bulk`
- [x] **Setup Modal Fleksibel** (`DeviceModal.tsx`): template cepat (*Armbian Tailscale*, *Armbian LAN*, *OpenWrt*, *Linux VPS*), upload file private key, dan tab **Bulk Import CSV**
- [x] **Fleet Control Center** (`server/src/routes/fleet.ts`, `FleetPage.tsx`): grid status paralel semua STB (`GET /api/fleet/summary`), filter grup, search, multi-select, batch shell command serentak (`POST /api/fleet/batch-command`), dan batch power actions (`POST /api/fleet/batch-power`)

### Fase 4 — Cron, Security & SSH Key Wizard
- [x] **Cron Job Manager** (`server/src/routes/security.ts`, `CronPage.tsx`): list, tambah (dengan preset jadwal), toggle pause/active, hapus, dan tombol **Run (Execute Now)**
- [x] **Open Ports & Diagnostics**: viewer `ss -tulpn` dan diagnostik Ping/Traceroute
- [x] **1-Klik Setup SSH Key (`ed25519`)**: generate via `ssh-keygen`, pasang ke `~/.ssh/authorized_keys`, verifikasi login key sebelum update profil terenkripsi

### External Storage / Disk Manager & Migrasi Web
- [x] **Disk & Partisi** (`server/src/routes/storage.ts`, `StoragePage.tsx`): deteksi `lsblk -J`, proteksi ketat eMMC/ZRAM (`mmcblk*`, `/`, `/boot`, `zram*`), format `ext4` (partisi / GPT disk penuh + konfirmasi ketik path), mount/unmount `/mnt/*`, auto-mount `/etc/fstab` berbasis `UUID` + `nofail` (backup `.stbpanel.bak` + `findmnt --verify`)
- [x] **Alokasi & Migrasi Web**: prepare `<mount>/www` (`www-data:www-data`), scan site Nginx & `/var/www/*` beserta ukuran, migrasi via `rsync`/`cp -a` (**Update Nginx `root`** atau **Symlink Mode**), rollback 1-klik, dan hapus backup `.bak-migrated-*` eksplisit
- [x] **Diagnostik Tool**: cek ketersediaan `lsblk`, `blkid`, `findmnt`, `mkfs.ext4`, `sfdisk`, `parted`, `rsync`, `fuser` di STB target

### GitHub Deploy Manager
- [x] **Store & Keamanan** (`server/src/store/deployStore.ts`, `server/src/deploy/deployer.ts`): profil repo di `server/data/deployments.json`, enkripsi token PAT **AES-256-GCM**, header `http.extraheader` sementara (token tidak pernah masuk `.git/config` atau log), sensor token otomatis, proteksi path sistem, dan concurrency lock
- [x] **Endpoint & Poller** (`server/src/routes/deploy.ts`, `server/src/deploy/poller.ts`): CRUD, **Init / Adopt Folder Existing** (backup `.bak-git-*` + preserve `.env`), **Check**, **Pull & Deploy**, **Rollback**, **History & Git Log**, **Generate SSH Deploy Key (`ed25519`)**, dan polling otomatis berkala (auto-deploy opsional)
- [x] **UI (`DeployPage.tsx`)**: daftar repo, badge status (`Synced`/`Update Tersedia`/`Deploying`/`Failed`/`Belum Di-clone`), preset post-deploy (*Static/PHP*, *Reload Nginx*, *Laravel/Composer*, *Node/Vite*, *Docker Compose*), log viewer, dan rollback per commit

### Prioritas 1–3 Enhancements (Selesai)
- [x] **P1 — Auto-Backup Terjadwal (`rclone` / USB)** (`server/src/store/backupStore.ts`, `server/src/backups/runner.ts`, `server/src/routes/backups.ts`, `BackupsAlertsPage.tsx`): backup MariaDB + `/etc/nginx` + `.env` ke Google Drive (`rclone`) / `/mnt/*` dengan retensi otomatis
- [x] **P1 — Alerts (Telegram/Discord) & Service Watchdog** (`server/src/store/alertStore.ts`, `server/src/alerts/watchdog.ts`, `server/src/routes/alerts.ts`): threshold suhu/eMMC/`/var/log`/service, auto-restart opsional, token terenkripsi AES-256-GCM, cooldown & riwayat event
- [x] **P2 — Health, Process Manager & HTTPS/Tunnel** (`server/src/routes/health.ts`, `HealthPage.tsx`): top 40 proses + Kill aman (PID sistem/sshd dilindungi), inspeksi PHP 8.2-FPM & MariaDB, ZRAM `/var/log` guard + truncate, status `tailscale serve` & `cloudflared`
- [x] **P3 — Windows 1-Klik Launcher** (`start-stbpanel.bat`, `start-stbpanel.vbs`), **Export/Import Terenkripsi** (`server/src/routes/exportImport.ts`, `SettingsPage.tsx`), dan **Code Splitting Vite** (`client/vite.config.ts`)

---

## 4. TODO Sesi Berikutnya (Belum Dikerjakan)

### Prioritas Tinggi (Validasi Live)
- [x] Jalankan `npm.cmd run dev`, tambahkan STB target (`100.120.144.81` port `22` user `root`) lewat UI **Add Server**
- [ ] Uji end-to-end semua menu di browser ke STB real:
  - [ ] Fleet summary & multi-STB batch command
  - [ ] Home metrics stream (WebSocket), CPU Governor switcher, Pinned Services
  - [ ] Websites Nginx: list `aikey`, `saham`, `stb-hub`, `umpeg`, view config & logs
  - [ ] Databases MariaDB: list `dpuprkalsel_umpeg2026` & tes download backup `.sql.gz`
  - [ ] Network: grafik `vnStat`, status peer `Tailscale`, & analisis folder eMMC `/`
  - [ ] Files SFTP: browse `/etc/nginx`, edit & simpan file dummy, upload/download
  - [ ] Terminal Web `xterm.js` (uji resize & `htop`)
  - [ ] Cron & Security: list open ports, tes ping, dan (opsional) uji 1-Klik SSH Key Setup
- [ ] Perbaiki bug minor jika ditemukan saat live testing (misal format output `ss -tulpn` / `vnstat` / `du` di STB real)

### Peningkatan Opsional (Nice to Have)
- [ ] **Code Splitting Frontend:** Peringatan Vite chunk JS `~1.03 MB` (`dist/assets/index-*.js`); tambahkan `manualChunks` (`recharts`, `xterm`, `react`) di `client/vite.config.ts` agar load lebih cepat
- [ ] **Thermal / Disk / Service Alerts:** Notifikasi threshold (suhu > 75°C, eMMC > 85%, service penting mati) + integrasi opsional webhook Telegram/Discord
- [ ] **Process Manager & Custom Macros:** Tab daftar proses (`ps`/`kill`) dan tombol perintah favorit (macro) yang bisa disimpan per STB atau global
- [ ] **WiFi Control (`nmcli`):** UI ringan untuk mengelola `wlan0` pada STB
- [ ] **Export/Import Daftar Server:** Backup terenkripsi profil STB agar mudah dipindahkan ke PC lain
- [ ] **Auth Lokal Dashboard (Opsional):** Tambah PIN/password login lokal jika nanti port backend ingin dibuka ke LAN (saat ini hanya bind `127.0.0.1:4100`)

---

## 5. Peta File Utama

```text
dashboard_stb/
├── plan.md                         # Dokumen status & TODO ini
├── package.json                    # dev, build, start
├── server/src/
│   ├── index.ts                    # Entry point (127.0.0.1:4100)
│   ├── types.ts
│   ├── utils/                      # crypto.ts (AES-256-GCM), sanitize.ts
│   ├── store/deviceStore.ts        # CRUD profil terenkripsi + group/notes
│   ├── ssh/sshPool.ts              # Persistent ssh2 connection pool
│   ├── metrics/collector.ts        # Batched metrics collector
│   ├── ws/wsServer.ts              # WS metrics & PTY terminal
│   └── routes/
│       ├── devices.ts              # CRUD, test, bulk import, pinned services
│       ├── fleet.ts                # /api/fleet summary, batch-command, batch-power
│       ├── system.ts               # overview, governor, power, systemd services/logs
│       ├── nginx.ts                # Nginx vhost CRUD, .bak + nginx -t, logs
│       ├── databases.ts            # MariaDB CRUD, backup .sql.gz, import SQL
│       ├── networkStorage.ts       # vnStat, Tailscale, du eMMC, safe cleanup
│       ├── files.ts                # SFTP browse, edit, upload/download, chmod
│       ├── docker.ts               # Container lifecycle, stats, logs, images
│       └── security.ts             # Cron, ss ports, ping/traceroute, ed25519 key wizard
└── client/src/
    ├── App.tsx, api.ts, types.ts
    ├── components/                 # Sidebar, Topbar, RingGauge, DeviceModal, ConfirmModal, LogModal
    └── pages/                      # FleetPage, HomePage, WebsitesPage, DatabasesPage,
                                    # NetworkPage, ServicesPage, FilesPage, DockerPage,
                                    # CronPage, TerminalPage, SettingsPage
```
