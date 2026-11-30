// A forgotten league password: `npm run password-key -- <league link name> '<new password>'`
// prints the key to paste into the Firebase console (Firestore → leagues → <league> → secrets →
// keys: adminKey for the admin password, statKey for stats entry, viewKey for Full stats). Devices
// unlock with the new password from then on.
import { createHash } from "node:crypto";
import { config as firebaseConfig } from "../src/lib/firebaseConfig";

const [slug, password] = process.argv.slice(2);
if (!slug || !password) {
  console.error("Usage: npm run password-key -- <league link name> '<new password>'");
  process.exit(1);
}
const url = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/(default)/documents/leagues/${encodeURIComponent(slug)}`;
const res = await fetch(url).catch(() => null);
if (!res) { console.error("Couldn't reach Firebase. Check the internet connection."); process.exit(1); }
if (!res.ok) { console.error(`No league called “${slug}” (${res.status}).`); process.exit(1); }
const salt = (await res.json()).fields?.salt?.stringValue;
if (!salt) { console.error("That league has no salt; it may be damaged."); process.exit(1); }
if (password.length < 6) console.warn("Note: the app asks for at least 6 characters.");
console.log(createHash("sha256").update(`${salt}:${password}`).digest("hex"));
