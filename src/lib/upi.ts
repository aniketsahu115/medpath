import "server-only";
import QRCode from "qrcode";
/** A UPI payment QR for the exact balance, or null when nothing is due or no UPI ID is set. */
export async function upiQr(upi: string | undefined, name: string, due: number, bill: string) {
  if (!upi || !(due > 0)) return null;
  const q = Object.entries({ pa: upi, pn: name, am: due.toFixed(2), cu: "INR", tn: `Bill ${bill}` }).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  return QRCode.toDataURL(`upi://pay?${q}`, { margin: 1, width: 360 });
}
