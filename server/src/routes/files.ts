import path from 'path';
import { Router } from 'express';
import type { SFTPWrapper } from 'ssh2';
import { sshPool } from '../ssh/sshPool';
import {
  assertSafeUnixPath,
  assertValidChmodMode,
  shellQuote,
} from '../utils/sanitize';

const router = Router();
const MAX_EDIT_BYTES = 2 * 1024 * 1024; // 2 MB inline editor limit

function withSftp<T>(deviceId: string, fn: (sftp: SFTPWrapper) => Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    sshPool
      .getClient(deviceId)
      .then((client) => {
        client.sftp((err, sftp) => {
          if (err) return reject(err);
          fn(sftp)
            .then((result) => {
              sftp.end();
              resolve(result);
            })
            .catch((fnErr) => {
              sftp.end();
              reject(fnErr);
            });
        });
      })
      .catch(reject);
  });
}

function joinPosix(dir: string, name: string): string {
  return path.posix.join(dir, name);
}

function modeToOctal(mode: number): string {
  return (mode & 0o777).toString(8).padStart(3, '0');
}

// List directory via SFTP
router.get('/:id/files', async (req, res) => {
  try {
    const dirPath = assertSafeUnixPath(String(req.query.path || '/'));
    const entries = await withSftp(req.params.id, (sftp) =>
      new Promise<Array<{
        name: string;
        path: string;
        isDir: boolean;
        isSymlink: boolean;
        sizeBytes: number;
        mode: string;
        modifiedAt: string;
      }>>((resolve, reject) => {
        sftp.readdir(dirPath, (err, list) => {
          if (err) return reject(err);
          const mapped = list.map((item) => {
            const isDir = (item.attrs.mode & 0o170000) === 0o040000;
            const isSymlink = (item.attrs.mode & 0o170000) === 0o120000;
            return {
              name: item.filename,
              path: joinPosix(dirPath, item.filename),
              isDir,
              isSymlink,
              sizeBytes: item.attrs.size,
              mode: modeToOctal(item.attrs.mode),
              modifiedAt: item.attrs.mtime
                ? new Date(item.attrs.mtime * 1000).toISOString()
                : '',
            };
          });
          mapped.sort((a, b) => {
            if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
            return a.name.localeCompare(b.name);
          });
          resolve(mapped);
        });
      })
    );

    const parent = dirPath === '/' ? null : path.posix.dirname(dirPath);
    res.json({ path: dirPath, parent, entries });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca direktori' });
  }
});

// Read text file for inline editor
router.get('/:id/files/content', async (req, res) => {
  try {
    const filePath = assertSafeUnixPath(String(req.query.path || ''));
    const result = await withSftp(req.params.id, (sftp) =>
      new Promise<{ path: string; sizeBytes: number; content: string }>((resolve, reject) => {
        sftp.stat(filePath, (statErr, stats) => {
          if (statErr) return reject(statErr);
          if (stats.size > MAX_EDIT_BYTES) {
            return reject(new Error(`File terlalu besar untuk editor inline (maks 2 MB)`));
          }
          const chunks: Buffer[] = [];
          const stream = sftp.createReadStream(filePath);
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('error', reject);
          stream.on('end', () => {
            const buf = Buffer.concat(chunks);
            resolve({
              path: filePath,
              sizeBytes: buf.length,
              content: buf.toString('utf8'),
            });
          });
        });
      })
    );
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membaca file' });
  }
});

// Save text file from inline editor
router.put('/:id/files/content', async (req, res) => {
  try {
    const filePath = assertSafeUnixPath(String(req.body?.path || ''));
    const content = req.body?.content;
    if (typeof content !== 'string') {
      res.status(400).json({ error: 'Konten file harus berupa teks' });
      return;
    }

    await withSftp(req.params.id, (sftp) =>
      new Promise<void>((resolve, reject) => {
        const stream = sftp.createWriteStream(filePath);
        stream.on('error', reject);
        stream.on('close', () => resolve());
        stream.end(Buffer.from(content, 'utf8'));
      })
    );
    res.json({ ok: true, path: filePath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menyimpan file' });
  }
});

// Download file streamed via SFTP
router.get('/:id/files/download', async (req, res) => {
  try {
    const filePath = assertSafeUnixPath(String(req.query.path || ''));
    const fileName = path.posix.basename(filePath);
    const client = await sshPool.getClient(req.params.id);

    client.sftp((err, sftp) => {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName.replace(/"/g, '')}"`);

      const stream = sftp.createReadStream(filePath);
      stream.on('error', (sErr: Error) => {
        sftp.end();
        if (!res.headersSent) {
          res.status(404).json({ error: sErr.message });
        } else {
          res.end();
        }
      });
      stream.on('close', () => {
        sftp.end();
      });
      stream.pipe(res);
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengunduh file' });
  }
});

// Upload file (base64 JSON payload)
router.post('/:id/files/upload', async (req, res) => {
  try {
    const targetDir = assertSafeUnixPath(String(req.body?.dir || '/'));
    const name = String(req.body?.name || '').trim();
    const contentBase64 = String(req.body?.contentBase64 || '');
    if (!name || name.includes('/') || name.includes('\\') || name === '.' || name === '..') {
      res.status(400).json({ error: 'Nama file upload tidak valid' });
      return;
    }

    const fullPath = joinPosix(targetDir, name);
    const buffer = Buffer.from(contentBase64, 'base64');

    await withSftp(req.params.id, (sftp) =>
      new Promise<void>((resolve, reject) => {
        const stream = sftp.createWriteStream(fullPath);
        stream.on('error', reject);
        stream.on('close', () => resolve());
        stream.end(buffer);
      })
    );
    res.status(201).json({ ok: true, path: fullPath, sizeBytes: buffer.length });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal upload file' });
  }
});

// Create folder
router.post('/:id/files/mkdir', async (req, res) => {
  try {
    const targetPath = assertSafeUnixPath(String(req.body?.path || ''));
    const result = await sshPool.exec(req.params.id, `mkdir -p ${shellQuote(targetPath)} 2>&1`, 10000);
    if (result.code !== 0) {
      res.status(400).json({ error: result.stdout.trim() || result.stderr.trim() || 'Gagal membuat folder' });
      return;
    }
    res.status(201).json({ ok: true, path: targetPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal membuat folder' });
  }
});

// Rename / Move
router.post('/:id/files/rename', async (req, res) => {
  try {
    const oldPath = assertSafeUnixPath(String(req.body?.oldPath || ''));
    const newPath = assertSafeUnixPath(String(req.body?.newPath || ''));
    await withSftp(req.params.id, (sftp) =>
      new Promise<void>((resolve, reject) => {
        sftp.rename(oldPath, newPath, (err) => {
          if (err) return reject(err);
          resolve();
        });
      })
    );
    res.json({ ok: true, oldPath, newPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal rename file' });
  }
});

// Chmod
router.post('/:id/files/chmod', async (req, res) => {
  try {
    const targetPath = assertSafeUnixPath(String(req.body?.path || ''));
    const mode = assertValidChmodMode(String(req.body?.mode || ''));
    const result = await sshPool.exec(req.params.id, `chmod ${mode} ${shellQuote(targetPath)} 2>&1`, 10000);
    if (result.code !== 0) {
      res.status(400).json({ error: result.stdout.trim() || result.stderr.trim() || 'Gagal chmod' });
      return;
    }
    res.json({ ok: true, path: targetPath, mode });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal mengubah permission' });
  }
});

// Delete file or directory
router.delete('/:id/files', async (req, res) => {
  try {
    const targetPath = assertSafeUnixPath(String(req.body?.path || req.query.path || ''));
    if (['/', '/bin', '/boot', '/dev', '/etc', '/lib', '/proc', '/root', '/sbin', '/sys', '/usr', '/var'].includes(targetPath)) {
      res.status(403).json({ error: `Direktori sistem "${targetPath}" dilindungi dan tidak boleh dihapus` });
      return;
    }
    const result = await sshPool.exec(req.params.id, `rm -rf ${shellQuote(targetPath)} 2>&1`, 15000);
    if (result.code !== 0) {
      res.status(400).json({ error: result.stdout.trim() || result.stderr.trim() || 'Gagal menghapus item' });
      return;
    }
    res.json({ ok: true, path: targetPath });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Gagal menghapus item' });
  }
});

export default router;
