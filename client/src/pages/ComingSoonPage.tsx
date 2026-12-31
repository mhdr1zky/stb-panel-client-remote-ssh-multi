import { CheckCircle2, Clock, Container, Database, FolderOpen, Globe, Network } from 'lucide-react';
import type { NavTab } from '../types';

interface RoadmapInfo {
  title: string;
  phase: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
  features: string[];
}

const ROADMAP: Partial<Record<NavTab, RoadmapInfo>> = {
  websites: {
    title: 'Websites Manager (Nginx + PHP 8.2-FPM)',
    phase: 'Fase 2',
    description:
      'Mengelola seluruh virtual host Nginx di /etc/nginx/sites-available dan sites-enabled (aikey, saham, stb-hub, umpeg, default) secara aman.',
    icon: Globe,
    features: [
      'Daftar site aktif & nonaktif + toggle 1-klik',
      'Wizard buat site Static / PHP 8.2 / Reverse Proxy',
      'Inline config editor dengan backup .bak otomatis & validasi nginx -t',
      'Viewer access.log & error.log',
    ],
  },
  databases: {
    title: 'Databases Manager (MariaDB)',
    phase: 'Fase 2',
    description:
      'Kelola MariaDB lokal di STB (seperti database dpuprkalsel_umpeg2026) langsung melalui socket auth root via SSH.',
    icon: Database,
    features: [
      'Daftar database, ukuran tabel, dan user MariaDB',
      'Buat database & user baru dengan hak akses terkontrol',
      '1-klik Backup (.sql.gz) & download ke PC via SFTP',
      'Import / restore file SQL',
    ],
  },
  network: {
    title: 'Network Insights (vnStat & Tailscale) + eMMC Cleanup',
    phase: 'Fase 2',
    description:
      'Memanfaatkan vnStat 2.10 dan Tailscale yang sudah berjalan di STB serta membantu menjaga eMMC 6.5 GB (72%) tetap lega.',
    icon: Network,
    features: [
      'Grafik pemakaian bandwidth harian/bulanan dari vnstat --json',
      'Status node & peer dari tailscale status --json',
      'Analisis folder terbesar di eMMC /',
      '1-klik cleanup aman (apt clean, journalctl --vacuum-size, docker prune)',
    ],
  },
  files: {
    title: 'SFTP File Manager & Code Editor',
    phase: 'Fase 3',
    description:
      'Browser file penuh ala aaPanel langsung via protokol SFTP yang sudah aktif di OpenSSH STB Anda.',
    icon: FolderOpen,
    features: [
      'Browse direktori, upload/download, rename, delete, mkdir',
      'Compress & extract archive (zip / tar.gz)',
      'Ubah permission (chmod) dan kepemilikan file',
      'Code Editor ringan untuk mengedit config server',
    ],
  },
  docker: {
    title: 'Docker Container Manager',
    phase: 'Fase 3',
    description:
      'Kelola container, image, volume, dan statistik resource Docker di STB tanpa perlu memasang panel tambahan.',
    icon: Container,
    features: [
      'Daftar semua container & status',
      'Start, Stop, Restart, Remove container',
      'Ringkasan CPU/RAM container (docker stats)',
      'Live container log viewer (docker logs -f)',
    ],
  },
  cron: {
    title: 'Cron Job Manager & Security Tools',
    phase: 'Fase 4',
    description:
      'Otomatisasi tugas terjadwal, pantau port terbuka, atur WiFi (nmcli), dan migrasi login ke SSH Key.',
    icon: Clock,
    features: [
      'Tambah, edit, hapus cron job + tombol Execute Now',
      'Daftar open ports (ss -tulpn) & diagnostik Ping/Traceroute',
      'Alert suhu, eMMC, dan service penting mati',
      'Wizard 1-Klik Setup SSH Key',
    ],
  },
};

export function ComingSoonPage({ tab }: { tab: NavTab }) {
  const info = ROADMAP[tab];
  if (!info) return null;
  const Icon = info.icon;

  return (
    <div className="mx-auto max-w-2xl rounded-2xl border border-slate-800/90 bg-[#0f172a]/90 p-8">
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-cyan-500/15 p-3.5 text-cyan-400">
          <Icon className="h-7 w-7" />
        </div>
        <div>
          <span className="inline-block rounded-full border border-cyan-500/30 bg-cyan-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-cyan-300">
            Roadmap • {info.phase}
          </span>
          <h2 className="mt-2 text-lg font-bold text-slate-100">{info.title}</h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-400">{info.description}</p>
        </div>
      </div>

      <div className="mt-6 space-y-2.5 rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Fitur yang Disiapkan
        </div>
        {info.features.map((feat) => (
          <div key={feat} className="flex items-center gap-2.5 text-sm text-slate-200">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            {feat}
          </div>
        ))}
      </div>
    </div>
  );
}
