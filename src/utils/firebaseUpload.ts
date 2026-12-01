import { getDownloadURL, ref, uploadBytesResumable } from 'firebase/storage';
import { storage } from '../firebase';
import {
  processPostVideoToDataUrl,
  resizeImageToBlob,
  resizeImageToDataUrl,
  resizePostImageToDataUrl,
} from './imageResize';

export interface FirebaseUploadResult {
  url: string;
  usedFirebaseStorage: boolean;
  notice?: string;
}

function sanitizeFilename(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned.slice(0, 60) || 'arquivo';
}

function uploadBlobWithProgress(
  path: string,
  data: Blob,
  contentType: string,
  onProgress?: (percent: number) => void,
  timeoutMs = 20000
): Promise<string> {
  return new Promise((resolve, reject) => {
    const storageRef = ref(storage, path);
    const task = uploadBytesResumable(storageRef, data, { contentType });

    let settled = false;
    let lastProgressAt = Date.now();

    const stallTimer = window.setInterval(() => {
      if (!settled && Date.now() - lastProgressAt > timeoutMs) {
        settled = true;
        window.clearInterval(stallTimer);
        task.cancel();
        reject(new Error('Tempo esgotado ao enviar para o Firebase Storage.'));
      }
    }, 2000);

    task.on(
      'state_changed',
      (snapshot) => {
        lastProgressAt = Date.now();
        if (snapshot.totalBytes > 0 && onProgress) {
          const pct = Math.min(
            99,
            Math.round((snapshot.bytesTransferred / snapshot.totalBytes) * 100)
          );
          onProgress(pct);
        }
      },
      (error) => {
        if (settled) return;
        settled = true;
        window.clearInterval(stallTimer);
        reject(error);
      },
      async () => {
        if (settled) return;
        settled = true;
        window.clearInterval(stallTimer);
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          onProgress?.(100);
          resolve(downloadUrl);
        } catch (err) {
          reject(err);
        }
      }
    );
  });
}

const IMAGE_EXTENSION_RE = /\.(jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i;
const VIDEO_EXTENSION_RE = /\.(mp4|webm|mov|m4v|3gp|ogg)$/i;

function isLikelyImageFile(file: File): boolean {
  if (file.type && file.type.startsWith('image/')) return true;
  if (!file.type || file.type === 'application/octet-stream') {
    return IMAGE_EXTENSION_RE.test(file.name);
  }
  return false;
}

function isLikelyVideoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return true;
  if (!file.type || file.type === 'application/octet-stream') {
    return VIDEO_EXTENSION_RE.test(file.name);
  }
  return false;
}

export async function uploadImageToFirebase(params: {
  file: File;
  folder: 'site-branding' | 'avatars' | 'cartomantes' | 'applications' | 'community' | 'profile-posts';
  ownerId: string;
  squareCrop?: boolean;
  maxDimension?: number;
  quality?: number;
  onProgress?: (percent: number) => void;
}): Promise<FirebaseUploadResult> {
  const {
    file,
    folder,
    ownerId,
    squareCrop = false,
    maxDimension = squareCrop ? 480 : 1280,
    quality = 0.85,
    onProgress,
  } = params;

  if (!isLikelyImageFile(file)) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG, WebP ou GIF).');
  }

  onProgress?.(5);
  let blob: Blob;
  try {
    blob = await resizeImageToBlob(file, maxDimension, quality, squareCrop);
  } catch {
    throw new Error(
      'Não foi possível ler esta imagem. Se for foto HEIC do iPhone, converta para JPG ou PNG.'
    );
  }

  const safeBase = sanitizeFilename(file.name.replace(/\.[^.]+$/, ''));
  const storagePath = `${folder}/${ownerId}/${Date.now()}_${safeBase}.jpg`;

  try {
    const url = await uploadBlobWithProgress(
      storagePath,
      blob,
      'image/jpeg',
      onProgress,
      15000
    );
    return { url, usedFirebaseStorage: true };
  } catch {
    // Graceful fallback if Firebase Storage bucket/rules are not yet activated in Console
    const fallbackUrl = squareCrop
      ? await resizeImageToDataUrl(file, 240, 0.78)
      : await resizePostImageToDataUrl(file, Math.min(maxDimension, 920), Math.min(quality, 0.76));
    onProgress?.(100);
    return {
      url: fallbackUrl,
      usedFirebaseStorage: false,
      notice:
        'Foto otimizada e salva diretamente no banco. Ative o Firebase Storage no Console Firebase para armazenar arquivos pesados em nuvem.',
    };
  }
}

export async function uploadVideoToFirebase(params: {
  file: File;
  folder: 'community' | 'profile-posts';
  ownerId: string;
  onProgress?: (percent: number) => void;
}): Promise<FirebaseUploadResult> {
  const { file, folder, ownerId, onProgress } = params;

  if (!isLikelyVideoFile(file)) {
    throw new Error('Selecione um arquivo de vídeo válido (MP4, WebM ou MOV).');
  }

  if (file.size > 35 * 1024 * 1024) {
    throw new Error('O vídeo ultrapassa 35 MB. Envie um arquivo menor ou cole um link https://.');
  }

  onProgress?.(3);
  const safeName = sanitizeFilename(file.name);
  const storagePath = `${folder}/${ownerId}/${Date.now()}_${safeName}`;

  try {
    const url = await uploadBlobWithProgress(
      storagePath,
      file,
      file.type || 'video/mp4',
      onProgress,
      45000
    );
    return { url, usedFirebaseStorage: true };
  } catch {
    const fallbackUrl = await processPostVideoToDataUrl(file);
    onProgress?.(100);
    return {
      url: fallbackUrl,
      usedFirebaseStorage: false,
      notice:
        'Vídeo comprimido salvo no banco. Para vídeos longos acima de 10s, ative o Firebase Storage e publique as regras storage.rules.',
    };
  }
}
