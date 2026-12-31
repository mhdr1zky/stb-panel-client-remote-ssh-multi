# STB Panel Client-Remote SSH-Multi

Dashboard pengendali **multi-STB / Linux ARM** bergaya **aaPanel** yang berjalan di **sisi client (PC lokal)** melalui **SSH & SFTP** — **tanpa memasang agent apa pun di STB**.

> Semua kredensial SSH, token GitHub PAT, token Telegram, dan Discord Webhook disimpan **terenkripsi lokal (AES-256-GCM)** di `server/data/` (masuk `.gitignore`) dan backend hanya mengikat ke `127.0.0.1:4100`.

---

## Fitur Utama

### 1. Multi-STB Fleet Control
- Kelola banyak perangkat STB/VPS sekaligus (Armbian Tailscale, Armbian LAN, OpenWrt, Linux VPS).
- Import massal via CSV (`Bulk Import`).
- **Fleet Control Center**: status online paralel, filter grup, multi-select, **batch shell command** serentak, dan **batch power actions**.

### 2. Monitoring & System Control
- **Home Dashboard**: 4 Ring Gauges (CPU, RAM, Swap, Disk), suhu SoC, CPU Governor switcher, Quick Actions (*Drop Cache*, *Sync NTP*, *Restart Network*, *Reboot*, *Shutdown*), grafik live CPU/Temp & Network RX/TX via WebSocket.
- **Services Manager**: daftar `systemd`, filter, Pin/Unpin, Start/Stop/Restart, dan modal `journalctl` logs.
- **Web Terminal**: terminal interaktif penuh (`xterm.js` + WebSocket PTY).

### 3. Websites (Nginx), Databases (MariaDB) & phpMyAdmin
- **Websites (Nginx)**: tambah/edit/toggle/hapus vhost, validasi `nginx -t` + backup `.bak` + rollback otomatis, logs viewer, shortcut buka **folder root web** di SFTP, dan tombol **Kunjungi Website** (deteksi otomatis URL publik **Tailscale Funnel**).
- **Databases (MariaDB)**: CRUD database & user, 1-klik backup `.sql.gz` stream, import SQL, dan **Open phpMyAdmin tanpa login** melalui **SSH loopback tunnel lokal (`127.0.0.1`)** (dengan 1-klik install jika belum terpasang).

### 4. External Storage / Disk Manager & Migrasi Web
- Deteksi flashdisk/HDD USB (`lsblk -J`) dengan **proteksi ketat eMMC/ZRAM** (`mmcblk*`, `/`, `/boot`, `zram*`).
- Format `ext4` (partisi / GPT disk penuh + konfirmasi ketik path).
- Mount/unmount `/mnt/*` dan auto-mount `/etc/fstab` berbasis **`UUID` + `nofail`**.
- Prepare `<mount>/www` (`www-data:www-data`) & migrasi penyimpanan web (**Update Nginx `root`** atau **Symlink Mode**) + rollback 1-klik.

### 5. GitHub Deploy Manager
- Hubungkan repo GitHub (publik, PAT terenkripsi, atau **SSH Deploy Key `ed25519`** read-only) ke folder web/app di STB.
- **Init / Adopt Folder Existing** (backup `.bak-git-*` + lindungi `.env`/uploads).
- Manual Check & **Auto-Check / Polling berkala** (opsional **Auto-Deploy**).
- Preset post-deploy (*Static/PHP*, *Reload Nginx*, *Laravel/Composer*, *Node/Vite*, *Docker Compose*), log viewer, dan **rollback per commit**.

### 6. File Manager (SFTP) & Code Editor
- Browse, shortcut folder, upload (maks 10 MB), download stream, `mkdir`, rename, `chmod`, delete.
- **Inline Code Editor (CodeMirror 6 + One Dark)** dengan **auto-detect syntax** (PHP, JS/TS/JSX/TSX, HTML, CSS, JSON, SQL, Python, YAML, Markdown, Bash/Shell, Nginx Config, ENV/INI), nomor baris, `Ctrl+F` cari, dan `Ctrl+S` simpan.

### 7. Backups, Alerts, Health & Docker
- **Auto-Backup Terjadwal**: MariaDB + `/etc/nginx` + `.env` → simpan ke USB `/mnt/*` dan/atau **`rclone` cloud remote** (Google Drive, dll.) dengan retensi otomatis.
- **Alerts & Watchdog**: notifikasi **Telegram / Discord** untuk suhu SoC, eMMC `/`, `/var/log` ZRAM, dan service mati (opsi auto-restart).
- **Health, Processes & HTTPS**: live Process Manager (`ps`/Kill aman), inspeksi PHP 8.2-FPM & MariaDB, ZRAM `/var/log` guard + truncate, status `tailscale serve` / Funnel & `cloudflared`.
- **Docker Manager**: deteksi otomatis, Start/Stop/Restart/Remove container & image, logs, serta tombol **Aktifkan / Nonaktifkan Docker** (hemat RAM di STB 2 GB).
- **Cron & Security**: kelola crontab + Run Now, open ports (`ss -tulpn`), diagnostik Ping/Traceroute, dan **1-Klik Setup SSH Key (`ed25519`)**.

### 8. Kenyamanan Desktop & Keamanan
- **Export / Import Konfigurasi Terenkripsi** (`.stbpanel.enc`, AES-256-GCM + `scrypt` passphrase).
- **1-Klik Launcher Windows**: `start-stbpanel.bat` / `start-stbpanel.vbs`.
- **Frontend Code Splitting**: Vite `manualChunks` (`recharts`, `xterm`, `codemirror`, `lucide-react`).

---

## Teknologi
- **Backend:** Node.js, Express, TypeScript, `ws`, `ssh2`
- **Frontend:** React 18, Vite, Tailwind CSS v4, Recharts, `xterm.js`, CodeMirror 6, Lucide Icons

---

## Cara Menjalankan

### Prasyarat
- Node.js 18+ (teruji di Node v26.15.0)
- Windows PowerShell (gunakan `npm.cmd` bila execution policy memblokir `npm.ps1`)

### Instalasi
```powershell
npm.cmd install
npm.cmd --prefix server install
npm.cmd --prefix client install
```

### Mode Development
```powershell
npm.cmd run dev
```
- Frontend UI: `http://127.0.0.1:5173`
- Backend SSH Bridge: `http://127.0.0.1:4100`

### Mode Produksi / 1-Klik Launcher Windows
```powershell
npm.cmd run build
npm.cmd run start
```
Atau klik ganda **`start-stbpanel.bat`** / **`start-stbpanel.vbs`** untuk menjalankan di background dan otomatis membuka `http://127.0.0.1:4100`.

---

## Struktur Proyek

```text
├── start-stbpanel.bat / .vbs       # Launcher 1-klik Windows
├── package.json                    # Scripts root (dev, build, start)
├── server/src/
│   ├── index.ts                    # Entry point (127.0.0.1:4100)
│   ├── utils/                      # crypto.ts (AES-256-GCM), sanitize.ts
│   ├── store/                      # deviceStore, deployStore, backupStore, alertStore
│   ├── ssh/sshPool.ts              # Persistent ssh2 connection pool
│   ├── metrics/collector.ts        # Batched metrics collector
│   ├── databases/pmaManager.ts     # phpMyAdmin loopback auto-login tunnel
│   ├── deploy/                     # deployer.ts, poller.ts
│   ├── backups/runner.ts           # Scheduled backup runner (USB & rclone)
│   ├── alerts/watchdog.ts          # Threshold watchdog (Telegram/Discord)
│   ├── ws/wsServer.ts              # WebSocket metrics & PTY terminal
│   └── routes/                     # REST API per modul
└── client/src/
    ├── App.tsx, api.ts, types.ts
    ├── components/                 # Sidebar, Topbar, CodeEditor, RingGauge, Modals
    └── pages/                      # Fleet, Home, Websites, Deploy, Databases,
                                    # BackupsAlerts, Network, Storage, Health,
                                    # Services, Files, Docker, Cron, Terminal, Settings
```

---

## Catatan Keamanan
- Direktori `server/data/` (berisi `.master.key`, `devices.json`, `deployments.json`, `backups.json`, `alerts.json`) **tidak pernah di-commit ke Git**.
- Server backend secara default hanya mendengarkan di **`127.0.0.1:4100`**.
- Fitur phpMyAdmin tanpa login **tidak pernah diekspos ke LAN/Tailscale** — hanya berjalan di loopback STB (`127.0.0.1:18080`) melalui SSH tunnel lokal.

---

## Lisensi
Penggunaan pribadi / internal — bebas dimodifikasi sesuai kebutuhan infrastruktur STB Anda.
