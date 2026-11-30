// What kind of QR is in this picture? Prints the format only, never the data.
//
//   node scripts/aadhaar/qr-kind.mjs path/to/picture.png
//
// For "That isn't an Aadhaar Secure QR" on /me: it says whether the QR is
// UIDAI's Secure QR (one long number), an XML block (old cards, DigiLocker),
// a link, or something else. For XML it prints the tag and attribute NAMES
// only, never their values, so the output holds no personal details and can
// be shared with the team. Nothing is saved or sent anywhere.
//
// It tries the picture at the same sizes as /me and says which size worked.
import sharp from "sharp";
import jsQR from "jsqr";

// The same sizes as /me, from src/ui/me/qr-sizes.ts (its test checks they match).
const PICTURE_SIZES = [1400, 2000, 2400, 1600, 3000, 1000];
const MAX_PICTURE_SIZE = 3000;
const pictureSizes = (longest) => [...new Set([...(longest <= MAX_PICTURE_SIZE ? [longest] : []), ...PICTURE_SIZES])];
const scaledTo = (w, h, size) => {
  const k = size / Math.max(w, h);
  return { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) };
};

const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/aadhaar/qr-kind.mjs path/to/picture.png");
  process.exit(1);
}

async function decode(path) {
  const image = sharp(path).rotate();
  const { info: own } = await image.clone().raw().toBuffer({ resolveWithObject: true });
  const sizes = pictureSizes(Math.max(own.width, own.height));
  for (const size of sizes) {
    const { width, height } = scaledTo(own.width, own.height, size);
    const { data, info } = await image.clone().resize(width, height).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const code = jsQR(new Uint8ClampedArray(data), info.width, info.height, { inversionAttempts: "attemptBoth" });
    if (code?.data) return { text: code.data, size: `${info.width}x${info.height}`, full: `${own.width}x${own.height}` };
  }
  return { text: null, full: `${own.width}x${own.height}`, tried: sizes };
}

const found = await decode(file);
if (!found.text) {
  console.log(`No QR found (picture ${found.full}; tried longest side ${found.tried.join(", ")} px).`);
  process.exit(2);
}

const t = found.text.trim();
console.log(`QR read at ${found.size} (picture ${found.full}), ${t.length} characters.`);
if (/^\d+$/.test(t)) {
  console.log("Kind: UIDAI Secure QR (one long number). /me can check this one.");
} else if (t.startsWith("<")) {
  const root = /^<\?xml[^>]*>\s*<([\w:.-]+)/.exec(t)?.[1] ?? /^<([\w:.-]+)/.exec(t)?.[1] ?? "?";
  const names = [...new Set([...t.matchAll(/\s([\w:.-]+)\s*=\s*["']/g)].map((m) => m[1]))];
  console.log(`Kind: XML, root element <${root}>.`);
  console.log(`Attribute names (values not shown): ${names.join(", ") || "none"}`);
  console.log(
    root === "PrintLetterBarcodeData"
      ? "This is the old, unsigned Aadhaar QR: anyone can type one, so it can't prove anything."
      : "Signed XML from DigiLocker or mAadhaar, not UIDAI's Secure QR. /me does not read this format yet.",
  );
} else if (/^https?:\/\//i.test(t)) {
  console.log(`Kind: a link to ${new URL(t).host} (path not shown). Not an Aadhaar Secure QR.`);
} else {
  console.log(`Kind: other text, starting with character types: ${[...t.slice(0, 8)].map((c) => (/\d/.test(c) ? "9" : /[a-z]/i.test(c) ? "a" : c)).join("")}`);
}
