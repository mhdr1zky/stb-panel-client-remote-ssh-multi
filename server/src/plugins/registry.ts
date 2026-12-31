export interface PluginDefinition {
  id: string;
  name: string;
  shortName: string;
  version: string;
  category: 'stack' | 'network' | 'storage' | 'system';
  description: string;
  requirements: string[];
  comingSoon?: boolean;
}

export const PLUGIN_REGISTRY: PluginDefinition[] = [
  {
    id: 'web-casaos',
    name: 'Web ↔ CasaOS Switcher',
    shortName: 'Web / CasaOS',
    version: '1.0.0',
    category: 'stack',
    description:
      'Manajemen switch mode antara Web Stack (Nginx, PHP-FPM, MariaDB) dan CasaOS/Docker untuk menghemat RAM STB, lengkap dengan pre-flight check, deteksi konflik port, auto-installer CasaOS/Docker (opsi USB /mnt/*), remember containers, dan boot default.',
    requirements: ['Debian / Armbian', 'systemd', 'SSH root'],
  },
  {
    id: 'samba-nas',
    name: 'Samba / NAS Share',
    shortName: 'Samba NAS',
    version: '0.1.0',
    category: 'storage',
    description:
      'Kelola folder share Samba/SMB di USB eksternal beserta user akses jaringan lokal tanpa edit smb.conf manual.',
    requirements: ['samba', 'systemd'],
    comingSoon: true,
  },
  {
    id: 'wifi-nmcli',
    name: 'WiFi Manager (nmcli)',
    shortName: 'WiFi Control',
    version: '0.1.0',
    category: 'network',
    description:
      'Scan SSID, hubungkan/putus WiFi wlan0, dan pantau kekuatan sinyal langsung dari STB Panel.',
    requirements: ['NetworkManager (nmcli)'],
    comingSoon: true,
  },
  {
    id: 'tunnel-helper',
    name: 'Tunnel & HTTPS Helper',
    shortName: 'Tunnel Helper',
    version: '0.1.0',
    category: 'network',
    description:
      'Preset cepat expose service lokal (termasuk CasaOS) melalui Tailscale Serve/Funnel atau Cloudflared.',
    requirements: ['tailscale atau cloudflared'],
    comingSoon: true,
  },
];

export function getPluginDefinition(pluginId: string): PluginDefinition | null {
  return PLUGIN_REGISTRY.find((p) => p.id === pluginId) || null;
}
