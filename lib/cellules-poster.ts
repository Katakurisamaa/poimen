"use client";

import QRCode from "qrcode";

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines = 2): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);
  return lines;
}

/** Generate a print-ready portrait PNG poster (1080×1520) containing the branded QR code. */
export async function generatePrintableQrPoster(opts: {
  title: string;
  subtitle?: string;
  churchName?: string;
  schedule?: string;
  url: string;
}): Promise<string> {
  const width = 1080;
  const height = 1520;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponible.");

  // Porcelain background (Céladon & Porcelaine print palette — immune to app light/dark mode)
  ctx.fillStyle = "#f4f8f6";
  ctx.fillRect(0, 0, width, height);

  // Outer celadon frame
  ctx.strokeStyle = "#0e6257";
  ctx.lineWidth = 4;
  drawRoundedRect(ctx, 42, 42, width - 84, height - 84, 34);
  ctx.stroke();

  // Top dark mineral banner
  ctx.fillStyle = "#122422";
  drawRoundedRect(ctx, 74, 74, width - 148, 290, 26);
  ctx.fill();

  // Eyebrow
  ctx.fillStyle = "#6cd0be";
  ctx.font = "700 22px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(
    `${(opts.churchName || "POIMÉN").toUpperCase()}  ·  CELLULES DE MAISON`,
    width / 2,
    146,
  );

  // Title
  ctx.fillStyle = "#edf5f4";
  ctx.font = "700 54px system-ui, -apple-system, Segoe UI, sans-serif";
  const titleLines = wrapText(ctx, opts.title, width - 220, 2);
  titleLines.forEach((line, index) => {
    ctx.fillText(line, width / 2, 224 + index * 64);
  });

  // Subtitle / Location pill
  const subtitleY = 435;
  ctx.fillStyle = "#0e6257";
  ctx.font = "700 30px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(opts.subtitle || "Trouvez une cellule proche de chez vous", width / 2, subtitleY);

  ctx.fillStyle = "#3d5451";
  ctx.font = "600 26px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText(opts.schedule || "Chaque jeudi à partir de 19 h 00", width / 2, subtitleY + 46);

  // QR Card
  const qrSize = 620;
  const cardPad = 40;
  const cardSize = qrSize + cardPad * 2;
  const cardX = (width - cardSize) / 2;
  const cardY = 530;

  ctx.fillStyle = "#ffffff";
  ctx.strokeStyle = "#d5e0dd";
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, cardX, cardY, cardSize, cardSize, 32);
  ctx.fill();
  ctx.stroke();

  const qrDataUrl = await QRCode.toDataURL(opts.url, {
    width: qrSize,
    margin: 2,
    color: { dark: "#122422", light: "#ffffff" },
  });

  await new Promise<void>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.drawImage(img, cardX + cardPad, cardY + cardPad, qrSize, qrSize);
      resolve();
    };
    img.onerror = () => reject(new Error("Impossible de dessiner le QR code."));
    img.src = qrDataUrl;
  });

  // Call-to-action footer
  ctx.fillStyle = "#122422";
  ctx.font = "700 32px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Scannez ce QR code avec votre téléphone", width / 2, cardY + cardSize + 88);

  ctx.fillStyle = "#3d5451";
  ctx.font = "500 24px system-ui, -apple-system, Segoe UI, sans-serif";
  ctx.fillText("Envoyez votre demande en 30 secondes pour être recontacté par le pilote.", width / 2, cardY + cardSize + 134);

  // Human-readable link pill
  const cleanUrl = opts.url.replace(/^https?:\/\//, "");
  ctx.fillStyle = "#e2f2ee";
  drawRoundedRect(ctx, 130, height - 165, width - 260, 64, 16);
  ctx.fill();
  ctx.fillStyle = "#0e6257";
  ctx.font = "600 22px ui-monospace, SFMono-Regular, Menlo, monospace";
  const displayUrl = cleanUrl.length > 56 ? `${cleanUrl.slice(0, 53)}…` : cleanUrl;
  ctx.fillText(displayUrl, width / 2, height - 125);

  return canvas.toDataURL("image/png");
}
