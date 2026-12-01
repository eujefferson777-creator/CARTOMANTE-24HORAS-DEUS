export async function resizeImageToDataUrl(
  file: File,
  maxDimension = 240,
  quality = 0.78
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
      el.src = imageUrl;
    });

    const encodeSquare = (dim: number, q: number): string => {
      const canvas = document.createElement('canvas');
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Navegador sem suporte para processamento de imagem.');
      }
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      ctx.drawImage(img, sx, sy, side, side, 0, 0, dim, dim);
      return canvas.toDataURL('image/jpeg', q);
    };

    const attempts: [number, number][] = [
      [maxDimension, quality],
      [maxDimension, 0.58],
      [Math.min(maxDimension, 180), 0.48],
      [144, 0.4],
    ];

    let dataUrl = '';
    for (const [dim, q] of attempts) {
      dataUrl = encodeSquare(dim, q);
      if (dataUrl.length <= 95000) {
        return dataUrl;
      }
    }
    throw new Error('A foto de perfil ficou muito pesada. Escolha outra imagem.');
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export async function resizePostImageToDataUrl(
  file: File,
  maxDimension = 960,
  quality = 0.78
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione uma imagem válida (JPG, PNG ou WebP).');
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
      el.src = imageUrl;
    });

    const encodeAt = (limit: number, q: number): string => {
      const scale = Math.min(1, limit / Math.max(img.width, img.height));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Navegador sem suporte para processamento de imagem.');
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);
      return canvas.toDataURL('image/jpeg', q);
    };

    const attempts: [number, number][] = [
      [maxDimension, quality],
      [720, 0.66],
      [560, 0.56],
      [440, 0.46],
    ];

    for (const [limit, q] of attempts) {
      const candidate = encodeAt(limit, q);
      if (candidate.length <= 730000) {
        return candidate;
      }
    }
    throw new Error('A imagem ficou muito pesada. Escolha outra imagem ou cole um link https://.');
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

export async function resizeImageToBlob(
  file: File,
  maxDimension = 1280,
  quality = 0.84,
  squareCrop = false
): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
  }

  const imageUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
      el.src = imageUrl;
    });

    const canvas = document.createElement('canvas');
    if (squareCrop) {
      canvas.width = maxDimension;
      canvas.height = maxDimension;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Navegador sem suporte para processamento de imagem.');
      const side = Math.min(img.width, img.height);
      const sx = (img.width - side) / 2;
      const sy = (img.height - side) / 2;
      ctx.drawImage(img, sx, sy, side, side, 0, 0, maxDimension, maxDimension);
    } else {
      const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Navegador sem suporte para processamento de imagem.');
      ctx.drawImage(img, 0, 0, targetW, targetH);
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Falha ao preparar a imagem para envio.'));
        },
        'image/jpeg',
        quality
      );
    });
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}

function readBlobAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao converter o vídeo selecionado.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo de vídeo.'));
    reader.readAsDataURL(blob);
  });
}

export async function processPostVideoToDataUrl(file: File): Promise<string> {
  if (!file.type.startsWith('video/')) {
    throw new Error('Selecione um arquivo de vídeo válido (MP4, WebM ou MOV).');
  }

  if (file.size > 80 * 1024 * 1024) {
    throw new Error('O vídeo ultrapassa 80 MB. Envie um clipe menor ou cole um link https://.');
  }

  if (file.size <= 520 * 1024) {
    const directDataUrl = await readBlobAsDataUrl(file);
    if (directDataUrl.length <= 740000) {
      return directDataUrl;
    }
  }

  if (typeof MediaRecorder === 'undefined') {
    throw new Error(
      'Seu navegador não suporta compressão automática de vídeo. Use um vídeo menor que 500 KB ou cole um link https://.'
    );
  }

  const videoUrl = URL.createObjectURL(file);
  const videoEl = document.createElement('video');
  videoEl.src = videoUrl;
  videoEl.muted = true;
  videoEl.playsInline = true;
  videoEl.preload = 'auto';

  try {
    await new Promise<void>((resolve, reject) => {
      videoEl.onloadedmetadata = () => resolve();
      videoEl.onerror = () => reject(new Error('Não foi possível abrir este vídeo no navegador.'));
    });

    const maxSide = 440;
    const rawW = videoEl.videoWidth || 440;
    const rawH = videoEl.videoHeight || 248;
    const scale = Math.min(1, maxSide / Math.max(rawW, rawH));
    const width = Math.max(2, Math.round((rawW * scale) / 2) * 2);
    const height = Math.max(2, Math.round((rawH * scale) / 2) * 2);

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Não foi possível inicializar o canvas de vídeo.');
    }

    const stream = canvas.captureStream(18);
    try {
      const capStream =
        (videoEl as HTMLVideoElement & { captureStream?: () => MediaStream }).captureStream?.() ||
        (videoEl as HTMLVideoElement & { mozCaptureStream?: () => MediaStream }).mozCaptureStream?.();
      capStream?.getAudioTracks().forEach((track) => stream.addTrack(track));
    } catch {
      // Proceed silently without audio track if cross-origin/codec restricts captureStream
    }

    const mimeType = ['video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((type) =>
      MediaRecorder.isTypeSupported(type)
    );

    const recorder = new MediaRecorder(
      stream,
      mimeType ? { mimeType, videoBitsPerSecond: 320000 } : { videoBitsPerSecond: 320000 }
    );

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        chunks.push(ev.data);
      }
    };

    const recordedBlob = await new Promise<Blob>((resolve, reject) => {
      let rafId = 0;
      let stopped = false;

      const finish = () => {
        if (stopped) return;
        stopped = true;
        cancelAnimationFrame(rafId);
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      };

      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      };
      recorder.onerror = () => reject(new Error('Falha ao comprimir o vídeo selecionado.'));

      const renderFrame = () => {
        if (stopped) return;
        if (videoEl.ended || videoEl.paused) {
          finish();
          return;
        }
        ctx.drawImage(videoEl, 0, 0, width, height);
        rafId = requestAnimationFrame(renderFrame);
      };

      const maxMs = Math.min(13000, Math.max(2000, (videoEl.duration || 10) * 1000));
      const timer = window.setTimeout(finish, maxMs);
      videoEl.onended = () => {
        window.clearTimeout(timer);
        finish();
      };

      recorder.start(250);
      videoEl
        .play()
        .then(() => {
          rafId = requestAnimationFrame(renderFrame);
        })
        .catch(() => {
          window.clearTimeout(timer);
          if (recorder.state !== 'inactive') recorder.stop();
          reject(new Error('Não foi possível reproduzir o vídeo para compressão.'));
        });
    });

    const compressedDataUrl = await readBlobAsDataUrl(recordedBlob);
    if (compressedDataUrl.length > 740000) {
      throw new Error(
        'O vídeo ainda ficou grande para envio direto. Use um clipe mais curto (até 10s) ou cole um link https://.'
      );
    }
    return compressedDataUrl;
  } finally {
    videoEl.pause();
    URL.revokeObjectURL(videoUrl);
  }
}

export function getYoutubeEmbedUrl(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl);
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'youtu.be') {
      const id = url.pathname.replace(/^\//, '').split('/')[0];
      return id ? `https://www.youtube-nocookie.com/embed/${id}` : null;
    }
    if (host === 'youtube.com' || host === 'm.youtube.com') {
      if (url.pathname.startsWith('/shorts/')) {
        const id = url.pathname.replace('/shorts/', '').split('/')[0];
        return id ? `https://www.youtube-nocookie.com/embed/${id}` : null;
      }
      const v = url.searchParams.get('v');
      return v ? `https://www.youtube-nocookie.com/embed/${v}` : null;
    }
    return null;
  } catch {
    return null;
  }
}

export function normalizeWhatsappLink(rawInput: string, cartomanteName: string): string {
  const trimmed = rawInput.trim();
  const greeting = encodeURIComponent(
    `Olá ${cartomanteName}, vim pelo seu perfil no Cartomantes 24h e gostaria de agendar uma leitura.`
  );

  if (trimmed.startsWith('https://wa.me/') || trimmed.startsWith('https://api.whatsapp.com/')) {
    return trimmed.slice(0, 256);
  }

  const digits = trimmed.replace(/\D/g, '');
  if (digits.length >= 10) {
    const withCountry = digits.startsWith('55') ? digits : `55${digits}`;
    return `https://wa.me/${withCountry}?text=${greeting}`.slice(0, 256);
  }

  throw new Error('Informe um número de WhatsApp válido com DDD (ex.: 11999998888) ou link https://wa.me/...');
}

export function formatBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
  });
}
