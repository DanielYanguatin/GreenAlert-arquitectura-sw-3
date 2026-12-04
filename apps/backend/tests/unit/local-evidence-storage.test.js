import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createLocalEvidenceStorage } from '../../src/modules/reportes-creacion/adapters/outbound/local-evidence-storage.js';

const crearFs = () => {
  const archivos = new Map();
  return {
    archivos,
    mkdir: async () => {},
    writeFile: async (ruta, buffer) => { archivos.set(ruta, buffer); },
    unlink: async (ruta) => { archivos.delete(ruta); },
  };
};

const crearStorage = (fs) => createLocalEvidenceStorage({
  uploadDir: path.join('base', 'uploads'),
  randomUUID: () => '11111111-2222-3333-4444-555555555555',
  fs, path, validateUploadedFilesContent: () => null,
});

test('guarda la evidencia con nombre generado y payload local', async () => {
  const fs = crearFs();
  const { uploadResult, evidencia } = await crearStorage(fs).upload(
    { buffer: Buffer.from('x'), originalname: '../../etc/passwd.png', mimetype: 'image/png', size: 1 },
    { idReporte: 7, idUsuario: 3, orden: 1, hashSha256: 'abc' });

  const esperado = path.join('base', 'uploads', 'evidencias', '11111111-2222-3333-4444-555555555555.png');
  assert.equal(uploadResult.local_path, esperado);
  assert.ok(fs.archivos.has(esperado));
  assert.equal(evidencia.url_archivo, '/uploads/evidencias/11111111-2222-3333-4444-555555555555.png');
  assert.equal(evidencia.storage_provider, 'local');
  assert.equal(evidencia.tipo_archivo, 'imagen');
  assert.equal(evidencia.cloudinary_public_id, null);
  assert.equal(evidencia.nombre_original, '../../etc/passwd.png');
  assert.equal(evidencia.hash_sha256, 'abc');
});

test('clasifica video y usa bin para MIME desconocido', async () => {
  const storage = crearStorage(crearFs());
  const video = await storage.upload({ buffer: Buffer.from('v'), mimetype: 'video/mp4', size: 1 }, { orden: 1 });
  const otro = await storage.upload({ buffer: Buffer.from('o'), mimetype: 'application/x-raro', size: 1 }, { orden: 2 });
  assert.equal(video.evidencia.tipo_archivo, 'video');
  assert.match(otro.evidencia.url_archivo, /\.bin$/);
});

test('la compensación borra solo archivos locales', async () => {
  const fs = crearFs();
  const storage = crearStorage(fs);
  const { uploadResult } = await storage.upload({ buffer: Buffer.from('x'), mimetype: 'image/jpeg', size: 1 }, { orden: 1 });
  await storage.cleanup([uploadResult, { public_id: 'cloudinary/x' }, null]);
  assert.equal(fs.archivos.size, 0);
});
