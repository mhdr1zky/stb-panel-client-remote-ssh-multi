import type { Server as HttpServer } from 'http';
import { URL } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import type { ClientChannel } from 'ssh2';
import { collectMetrics } from '../metrics/collector';
import { deviceStore } from '../store/deviceStore';
import { sshPool } from '../ssh/sshPool';

function safeSend(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function attachWebSocketServer(server: HttpServer): void {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    const reqUrl = new URL(req.url || '/ws', 'http://127.0.0.1');
    const type = reqUrl.searchParams.get('type');
    const deviceId = reqUrl.searchParams.get('deviceId') || '';

    if (!deviceId) {
      safeSend(ws, { type: 'error', message: 'Missing deviceId parameter' });
      ws.close();
      return;
    }

    if (type === 'metrics') {
      let stopped = false;
      let busy = false;

      const tick = async () => {
        if (stopped || busy || ws.readyState !== WebSocket.OPEN) return;
        busy = true;
        try {
          const profile = deviceStore.getById(deviceId);
          if (!profile) {
            safeSend(ws, { type: 'error', message: 'Server profile tidak ditemukan' });
            ws.close();
            return;
          }
          const metrics = await collectMetrics(deviceId, profile.pinnedServices);
          if (!stopped) {
            safeSend(ws, { type: 'metrics', data: metrics });
          }
        } catch (err) {
          if (!stopped) {
            safeSend(ws, {
              type: 'error',
              message: err instanceof Error ? err.message : 'Gagal membaca metrik STB',
            });
          }
        } finally {
          busy = false;
        }
      };

      void tick();
      const timer = setInterval(() => {
        void tick();
      }, 2500);

      ws.on('close', () => {
        stopped = true;
        clearInterval(timer);
      });
      return;
    }

    if (type === 'terminal') {
      const cols = Number(reqUrl.searchParams.get('cols')) || 100;
      const rows = Number(reqUrl.searchParams.get('rows')) || 30;
      let stream: ClientChannel | null = null;

      try {
        safeSend(ws, { type: 'status', status: 'connecting' });
        stream = await sshPool.openShell(deviceId, cols, rows);
        safeSend(ws, { type: 'status', status: 'connected' });

        stream.on('data', (chunk: Buffer) => {
          safeSend(ws, { type: 'output', data: chunk.toString('utf8') });
        });

        stream.stderr.on('data', (chunk: Buffer) => {
          safeSend(ws, { type: 'output', data: chunk.toString('utf8') });
        });

        stream.on('close', () => {
          safeSend(ws, { type: 'status', status: 'closed' });
          if (ws.readyState === WebSocket.OPEN) {
            ws.close();
          }
        });

        ws.on('message', (raw) => {
          if (!stream) return;
          try {
            const msg = JSON.parse(raw.toString('utf8'));
            if (msg.type === 'input' && typeof msg.data === 'string') {
              stream.write(msg.data);
            } else if (msg.type === 'resize') {
              const nextRows = Math.max(10, Math.min(120, Math.floor(Number(msg.rows) || 30)));
              const nextCols = Math.max(20, Math.min(300, Math.floor(Number(msg.cols) || 100)));
              stream.setWindow(nextRows, nextCols, 0, 0);
            }
          } catch {
            // ignore malformed frame
          }
        });

        ws.on('close', () => {
          if (stream) {
            try {
              stream.end();
              stream.close();
            } catch {
              // ignore
            }
            stream = null;
          }
        });
      } catch (err) {
        safeSend(ws, {
          type: 'error',
          message: err instanceof Error ? err.message : 'Gagal membuka sesi SSH terminal',
        });
        ws.close();
      }
      return;
    }

    safeSend(ws, { type: 'error', message: `Unknown WebSocket type: ${type}` });
    ws.close();
  });
}
