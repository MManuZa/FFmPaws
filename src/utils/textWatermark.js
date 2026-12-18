/**
 * Utilidad para renderizar una marca de agua de texto a PNG en Canvas,
 * reutilizando el pipeline de marca de agua por imagen en WebCodecs y FFmpeg WASM.
 */

export function computeTextWatermarkDimensions(textWidth, fontSize = 96, padding = 24) {
  const safeTextW = Number.isFinite(textWidth) && textWidth > 0 ? textWidth : fontSize;
  const width = Math.max(2, Math.ceil((safeTextW + padding * 2) / 2) * 2);
  const height = Math.max(2, Math.ceil((fontSize * 1.35 + padding * 2) / 2) * 2);
  return { width, height };
}

export function renderTextWatermarkFile({ text, color = '#ffffff', shadow = true }) {
  const trimmed = String(text || '').trim();
  if (!trimmed) return Promise.resolve(null);

  const fontSize = 96;
  const padding = 24;
  const font = `700 ${fontSize}px "Plus Jakarta Sans", Inter, system-ui, sans-serif`;

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);

  ctx.font = font;
  const metrics = ctx.measureText(trimmed);
  const { width, height } = computeTextWatermarkDimensions(metrics.width, fontSize, padding);

  canvas.width = width;
  canvas.height = height;

  ctx.clearRect(0, 0, width, height);
  ctx.font = font;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  if (shadow) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
    ctx.shadowBlur = 14;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 4;
  }
  ctx.fillStyle = color || '#ffffff';
  ctx.fillText(trimmed, width / 2, height / 2);

  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null);
        return;
      }
      const file = new File([blob], 'marca-de-agua-texto.png', { type: 'image/png' });
      const previewUrl = URL.createObjectURL(blob);
      resolve({ file, previewUrl });
    }, 'image/png');
  });
}
