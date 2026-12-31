import cors from 'cors';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import alertsRouter from './routes/alerts';
import backupsRouter from './routes/backups';
import databasesRouter from './routes/databases';
import deployRouter from './routes/deploy';
import devicesRouter from './routes/devices';
import dockerRouter from './routes/docker';
import exportImportRouter from './routes/exportImport';
import filesRouter from './routes/files';
import fleetRouter from './routes/fleet';
import healthRouter from './routes/health';
import networkStorageRouter from './routes/networkStorage';
import nginxRouter from './routes/nginx';
import pluginsRouter from './routes/plugins';
import securityRouter from './routes/security';
import storageRouter from './routes/storage';
import systemRouter from './routes/system';
import { startWatchdog } from './alerts/watchdog';
import { startBackupScheduler } from './backups/runner';
import { startDeployPoller } from './deploy/poller';
import { attachWebSocketServer } from './ws/wsServer';

const PORT = Number(process.env.PORT) || 4100;
const HOST = process.env.HOST || '127.0.0.1';

const app = express();
app.use(express.json({ limit: '15mb' }));
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin)) {
        return cb(null, true);
      }
      return cb(new Error('Origin not allowed by local STBPanel CORS policy'));
    },
  })
);

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'stbpanel-server', timestamp: Date.now() });
});

app.use('/api/devices', devicesRouter);
app.use('/api/devices', systemRouter);
app.use('/api/devices', nginxRouter);
app.use('/api/devices', databasesRouter);
app.use('/api/devices', networkStorageRouter);
app.use('/api/devices', storageRouter);
app.use('/api/devices', deployRouter);
app.use('/api/devices', backupsRouter);
app.use('/api/devices', alertsRouter);
app.use('/api/devices', healthRouter);
app.use('/api/devices', filesRouter);
app.use('/api/devices', dockerRouter);
app.use('/api/devices', pluginsRouter);
app.use('/api/devices', securityRouter);
app.use('/api/fleet', fleetRouter);
app.use('/api/config', exportImportRouter);

const clientDistPath = path.resolve(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

const server = http.createServer(app);
attachWebSocketServer(server);

server.listen(PORT, HOST, () => {
  console.log(`[STBPanel Server] Listening on http://${HOST}:${PORT}`);
  startDeployPoller();
  startBackupScheduler();
  startWatchdog();
});
