import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { DATA_DIR } from '../utils/crypto';

const router = Router();
const FILES = ['devices.json', 'deployments.json', 'backups.json', 'alerts.json', 'plugins.json'];

function deriveKey(passphrase: string, salt: Buffer): Buffer {
  return crypto.scryptSync(passphrase, salt, 32);
}

// Export all local STBPanel configs encrypted with a user-chosen passphrase
router.post('/export', (req, res) => {
  try {
    const passphrase = String(req.body?.passphrase || '');
    if (passphrase.length < 6) {
      res.status(400).json({ error: 'Passphrase minimal 6 karakter' });
      return;
    }

    const bundle: Record<string, unknown> = {};
    for (const file of FILES) {
      const fullPath = path.join(DATA_DIR, file);
      if (fs.existsSync(fullPath)) {
        bundle[file] = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      }
    }

    const salt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const key = deriveKey(passphrase, salt);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = Buffer.from(
      JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), bundle }),
      'utf8'
    );
    const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
    const tag = cipher.getAuthTag();

    const payload = {
      format: 'stbpanel-encrypted-export',
      version: 1,
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64'),
    };
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal export konfigurasi' });
  }
});

// Import encrypted backup bundle
router.post('/import', (req, res) => {
  try {
    const passphrase = String(req.body?.passphrase || '');
    const payload = req.body?.payload;
    if (!passphrase || !payload || payload.format !== 'stbpanel-encrypted-export') {
      res.status(400).json({ error: 'File export atau passphrase tidak valid' });
      return;
    }

    const salt = Buffer.from(String(payload.salt), 'base64');
    const iv = Buffer.from(String(payload.iv), 'base64');
    const tag = Buffer.from(String(payload.tag), 'base64');
    const data = Buffer.from(String(payload.data), 'base64');
    const key = deriveKey(passphrase, salt);

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8'));
    const bundle = parsed?.bundle || {};

    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
    const restored: string[] = [];
    for (const file of FILES) {
      if (bundle[file] !== undefined) {
        fs.writeFileSync(path.join(DATA_DIR, file), JSON.stringify(bundle[file], null, 2), {
          mode: 0o600,
        });
        restored.push(file);
      }
    }

    res.json({ ok: true, restored });
  } catch {
    res.status(400).json({ error: 'Gagal dekripsi file export (passphrase salah atau file rusak)' });
  }
});

export default router;
