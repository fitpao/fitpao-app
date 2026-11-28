import qrcode from "qrcode-generator";

/** a QR of `text`, drawn on the server as SVG from our own string (not user HTML) */
export function QrSvg({ text, label, className = "size-56" }: { text: string; label: string; className?: string }) {
  const qr = qrcode(0, "M");
  qr.addData(text);
  qr.make();
  return <div role="img" aria-label={label} className={`shrink-0 rounded-xl bg-white p-2 [&>svg]:size-full ${className}`} dangerouslySetInnerHTML={{ __html: qr.createSvgTag({ cellSize: 4, margin: 4, scalable: true }) }} />;
}
