// Almacenamiento de evidencias en disco local para desarrollo y demostración sin Cloudinary.
// Implementa el mismo puerto que cloudinary-evidence-storage.js: { upload, cleanup, validateContent }.
// El nombre del archivo lo genera el servidor (UUID + extensión según MIME): nunca se usa el nombre original.
const EXTENSIONES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/heic': 'heic',
  'image/heif': 'heif',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export const createLocalEvidenceStorage = ({
  uploadDir, publicPath = '/uploads', subcarpeta = 'evidencias',
  randomUUID, fs, path, validateUploadedFilesContent,
}) => {
  const carpeta = path.join(uploadDir, subcarpeta);

  const upload = async (file, { idReporte, idUsuario, orden, hashSha256 = null }) => {
    const nombre = `${randomUUID()}.${EXTENSIONES[file.mimetype] ?? 'bin'}`;
    const rutaLocal = path.join(carpeta, nombre);
    await fs.mkdir(carpeta, { recursive: true });
    await fs.writeFile(rutaLocal, file.buffer, { flag: 'wx' });

    return {
      uploadResult: { local_path: rutaLocal },
      evidencia: {
        id_reporte: idReporte,
        id_usuario: idUsuario,
        tipo_archivo: file.mimetype?.startsWith('video/') ? 'video' : 'imagen',
        url_archivo: `${publicPath}/${subcarpeta}/${nombre}`,
        nombre_original: file.originalname,
        mime_type: file.mimetype,
        tamano_bytes: file.size,
        hash_sha256: hashSha256,
        storage_provider: 'local',
        cloudinary_public_id: null,
        cloudinary_asset_id: null,
        cloudinary_resource_type: null,
        cloudinary_metadata: null,
        orden,
      },
    };
  };

  // Compensación best effort, igual que en Cloudinary.
  const cleanup = async (uploads) => {
    await Promise.allSettled(
      uploads
        .filter((u) => typeof u?.local_path === 'string')
        .map((u) => fs.unlink(u.local_path))
    );
  };

  return { upload, cleanup, validateContent: validateUploadedFilesContent };
};
