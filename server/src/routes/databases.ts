import { Router } from 'express';
import {
  getPmaStatus,
  installPmaOnStb,
  openPmaSession,
  stopPmaSession,
} from '../databases/pmaManager';
import { sshPool } from '../ssh/sshPool';
import { assertValidDbName, shellQuote } from '../utils/sanitize';

const router = Router();
const SYSTEM_DBS = new Set(['information_schema', 'performance_schema', 'mysql', 'sys']);

// List databases & MariaDB users
router.get('/:id/databases', async (req, res) => {
  try {
    const cmd = [
      'echo "===STATUS==="',
      'systemctl is-active mariadb 2>/dev/null || systemctl is-active mysql 2>/dev/null || echo inactive',
      'echo "===VERSION==="',
      'mysql -N -e "SELECT VERSION();" 2>/dev/null || echo unknown',
      'echo "===DBS==="',
      `mysql -N -e "SELECT s.SCHEMA_NAME, COUNT(t.TABLE_NAME), COALESCE(ROUND(SUM(t.DATA_LENGTH + t.INDEX_LENGTH) / 1024 / 1024, 2), 0) FROM information_schema.SCHEMATA s LEFT JOIN information_schema.TABLES t ON s.SCHEMA_NAME = t.TABLE_SCHEMA GROUP BY s.SCHEMA_NAME ORDER BY s.SCHEMA_NAME;" 2>/dev/null || true`,
      'echo "===USERS==="',
      `mysql -N -e "SELECT User, Host FROM mysql.user ORDER BY User, Host;" 2>/dev/null || true`,
    ].join('\n');

    const result = await sshPool.exec(req.params.id, cmd, 15000);
    const statusMatch = result.stdout.match(/===STATUS===\n([^\n]+)/);
    const versionMatch = result.stdout.match(/===VERSION===\n([^\n]+)/);
    const dbsBlock = result.stdout.match(/===DBS===\n([\s\S]*?)===USERS===/);
    const usersBlock = result.stdout.match(/===USERS===\n([\s\S]*)$/);

    const databases = (dbsBlock?.[1] || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, tablesStr, sizeMbStr] = line.split('\t');
        return {
          name,
          tables: Number(tablesStr) || 0,
          sizeMb: Number(sizeMbStr) || 0,
          isSystem: SYSTEM_DBS.has(name),
        };
      });

    const users = (usersBlock?.[1] || '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [user, host] = line.split('\t');
        return { user, host };
      });

    res.json({
      serviceStatus: statusMatch?.[1]?.trim() || 'unknown',
      version: versionMatch?.[1]?.trim() || 'unknown',
      databases,
      users,
    });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal memuat MariaDB' });
  }
});

// Create database (+ optional user)
router.post('/:id/databases', async (req, res) => {
  try {
    const dbName = assertValidDbName(String(req.body?.name || ''));
    const createUser = Boolean(req.body?.createUser);
    const dbUser = createUser ? assertValidDbName(String(req.body?.username || dbName)) : null;
    const dbPassword = createUser ? String(req.body?.password || '') : '';
    const dbHost = req.body?.userHost === '%' ? '%' : 'localhost';

    if (createUser && !dbPassword) {
      res.status(400).json({ error: 'Password user MariaDB wajib diisi' });
      return;
    }

    const statements: string[] = [
      `CREATE DATABASE \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;`,
    ];

    if (createUser && dbUser) {
      const escapedPass = dbPassword.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      statements.push(`CREATE USER IF NOT EXISTS '${dbUser}'@'${dbHost}' IDENTIFIED BY '${escapedPass}';`);
      statements.push(`GRANT ALL PRIVILEGES ON \`${dbName}\`.* TO '${dbUser}'@'${dbHost}';`);
      statements.push('FLUSH PRIVILEGES;');
    }

    const sql = statements.join('\n');
    const client = await sshPool.getClient(req.params.id);
    const execResult = await new Promise<{ code: number; stderr: string }>((resolve, reject) => {
      client.exec('mysql 2>&1', (err, stream) => {
        if (err) return reject(err);
        let stderr = '';
        stream.on('data', (d: Buffer) => {
          stderr += d.toString('utf8');
        });
        stream.stderr.on('data', (d: Buffer) => {
          stderr += d.toString('utf8');
        });
        stream.on('close', (code: number | null) => {
          resolve({ code: code ?? 0, stderr });
        });
        stream.end(sql);
      });
    });

    if (execResult.code !== 0) {
      res.status(400).json({ error: execResult.stderr.trim() || 'Gagal membuat database' });
      return;
    }

    res.status(201).json({ ok: true, name: dbName, user: dbUser });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat database' });
  }
});

// Drop database (system databases protected)
router.delete('/:id/databases/:dbName', async (req, res) => {
  try {
    const dbName = assertValidDbName(req.params.dbName);
    if (SYSTEM_DBS.has(dbName)) {
      res.status(403).json({ error: `Database sistem "${dbName}" tidak boleh dihapus` });
      return;
    }
    const sql = `DROP DATABASE \`${dbName}\`;`;
    const result = await sshPool.exec(req.params.id, `mysql -e ${shellQuote(sql)} 2>&1`, 15000);
    if (result.code !== 0) {
      res.status(400).json({ error: result.stdout.trim() || result.stderr.trim() || 'Gagal menghapus database' });
      return;
    }
    res.json({ ok: true, name: dbName });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus database' });
  }
});

// 1-Click Backup (.sql.gz streamed directly to browser)
router.get('/:id/databases/:dbName/backup', async (req, res) => {
  try {
    const dbName = assertValidDbName(req.params.dbName);
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const filename = `${dbName}-${stamp}.sql.gz`;

    const client = await sshPool.getClient(req.params.id);
    const cmd = `mysqldump --single-transaction --routines --triggers ${shellQuote(dbName)} | gzip -c`;

    client.exec(cmd, (err, stream) => {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }

      res.setHeader('Content-Type', 'application/gzip');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);

      stream.on('data', (chunk: Buffer) => {
        res.write(chunk);
      });
      stream.stderr.on('data', () => {
        // ignore warnings on stderr so gzip stream stays clean
      });
      stream.on('close', () => {
        res.end();
      });
      stream.on('error', () => {
        res.end();
      });
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal backup database' });
  }
});

// Import SQL into database
router.post('/:id/databases/:dbName/import', async (req, res) => {
  try {
    const dbName = assertValidDbName(req.params.dbName);
    if (SYSTEM_DBS.has(dbName)) {
      res.status(403).json({ error: `Import ke database sistem "${dbName}" tidak diizinkan` });
      return;
    }
    const sql = req.body?.sql;
    if (typeof sql !== 'string' || !sql.trim()) {
      res.status(400).json({ error: 'Konten SQL tidak boleh kosong' });
      return;
    }

    const client = await sshPool.getClient(req.params.id);
    const execResult = await new Promise<{ code: number; output: string }>((resolve, reject) => {
      client.exec(`mysql ${shellQuote(dbName)} 2>&1`, (err, stream) => {
        if (err) return reject(err);
        let output = '';
        stream.on('data', (d: Buffer) => {
          output += d.toString('utf8');
        });
        stream.stderr.on('data', (d: Buffer) => {
          output += d.toString('utf8');
        });
        stream.on('close', (code: number | null) => {
          resolve({ code: code ?? 0, output });
        });
        stream.end(sql);
      });
    });

    if (execResult.code !== 0) {
      res.status(400).json({ error: execResult.output.trim() || 'Gagal import SQL' });
      return;
    }
    res.json({ ok: true, name: dbName, output: execResult.output.trim() || 'Import SQL selesai.' });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal import SQL' });
  }
});

// phpMyAdmin (Passwordless Auto-Login over Local-Only SSH Loopback Tunnel)
router.get('/:id/databases/phpmyadmin/status', async (req, res) => {
  try {
    const status = await getPmaStatus(req.params.id);
    res.json(status);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Gagal cek status phpMyAdmin' });
  }
});

router.post('/:id/databases/phpmyadmin/install', async (req, res) => {
  try {
    const result = await installPmaOnStb(req.params.id);
    if (!result.ok) {
      res.status(400).json({ error: `Gagal memasang phpMyAdmin:\n${result.output}` });
      return;
    }
    res.json({ ok: true, output: result.output });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal memasang phpMyAdmin' });
  }
});

router.post('/:id/databases/phpmyadmin/open', async (req, res) => {
  try {
    const dbName = req.body?.dbName ? assertValidDbName(String(req.body.dbName)) : undefined;
    const result = await openPmaSession(req.params.id, dbName);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal membuka phpMyAdmin' });
  }
});

router.post('/:id/databases/phpmyadmin/stop', async (req, res) => {
  try {
    await stopPmaSession(req.params.id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghentikan tunnel phpMyAdmin' });
  }
});

export default router;
