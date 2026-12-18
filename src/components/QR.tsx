"use client";
import QRCode from "qrcode";
import { useEffect, useState } from "react";

export function QR({ value, size = 220 }: { value: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    QRCode.toDataURL(value, { margin: 1, width: size * 2, color: { dark: "#100e18", light: "#ffffff" } })
      .then(setSrc)
      .catch(() => setSrc(null));
  }, [value, size]);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} width={size} height={size} alt={`QR code to join: ${value}`} className="rounded-xl bg-white p-2" />
  ) : (
    <div style={{ width: size, height: size }} className="rounded-xl bg-panel2" />
  );
}
