/** Draws the example screens. The app and everything in it is invented. */
import { mkdirSync } from "node:fs";
import sharp from "sharp";

type Item = ["h" | "p" | "field" | "button" | "link" | "box", string];
const screens: Item[][] = [
  [["h", "Welcome to Demo Wallet"], ["p", "Send money to anyone in seconds"], ["field", "Mobile number"], ["button", "Continue"], ["p", "By continuing you accept our terms"]],
  [["h", "Enter the code"], ["p", "We sent a 6-digit code to your phone"], ["field", "_  _  _  _  _  _"], ["button", "Verify"], ["link", "Resend code"]],
  [["h", "Verify your identity"], ["p", "Upload both documents to go on"], ["box", "PAN card photo"], ["box", "Aadhaar photo (front and back)"], ["field", "Monthly income"], ["button", "Submit"]],
  [["h", "Link a bank account"], ["field", "Account number"], ["field", "IFSC code"], ["button", "Link account"], ["p", "A refundable charge of Rs 1 applies"]],
  [["h", "Send your first payment"], ["field", "Name or mobile number"], ["field", "Amount"], ["button", "Pay now"], ["p", "A fee may apply"]],
];
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
const text = (s: string, y: number, size: number, fill: string, extra = "") =>
  `<text x="40" y="${y}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" fill="${fill}" ${extra}>${escape(s)}</text>`;

mkdirSync("examples/demo-wallet", { recursive: true });
for (const [i, items] of screens.entries()) {
  let y = 170;
  const parts = items.map(([kind, label]) => {
    let svg = "";
    if (kind === "h") { svg = text(label, y, 38, "#1b1b1f", 'font-weight="700"'); y += 60; }
    if (kind === "p") { svg = text(label, y, 24, "#55555f"); y += 70; }
    if (kind === "link") { svg = text(label, y, 24, "#1456b8"); y += 60; }
    if (kind === "field") { svg = `<rect x="40" y="${y - 20}" width="560" height="84" rx="10" fill="#fff" stroke="#b9b9c4" stroke-width="2"/>${text(label, y + 31, 24, "#77777f", 'dx="22"')}`; y += 120; }
    if (kind === "box") { svg = `<rect x="40" y="${y - 20}" width="560" height="150" rx="10" fill="#f1f3f8" stroke="#8a93a8" stroke-width="2" stroke-dasharray="10 8"/>${text(`+  ${label}`, y + 64, 24, "#3d4660", 'dx="22"')}`; y += 190; }
    if (kind === "button") { svg = `<rect x="40" y="${y}" width="560" height="88" rx="12" fill="#1456b8"/><text x="320" y="${y + 55}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="27" font-weight="700" fill="#fff">${escape(label)}</text>`; y += 150; }
    return svg;
  });
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="1280"><rect width="640" height="1280" fill="#fafafc"/>${parts.join("")}</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(`examples/demo-wallet/${i + 1}.png`);
}
