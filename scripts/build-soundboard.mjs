import assert from "node:assert/strict";
import { lstat, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = join(root, "standalone-soundboard");
const manifest = JSON.parse(await readFile(join(source, "module.json"), "utf8"));
assert.equal(manifest.id, "galact-soundboard");
assert.match(manifest.version, /^\d+\.\d+\.\d+$/u);
for (const field of ["url", "manifest", "download"]) assert.equal(new URL(manifest[field]).protocol, "https:");

const files = Object.create(null);
async function collect(file) {
  const info = await lstat(file);
  assert.ok(!info.isSymbolicLink(), `Link simbólico não permitido: ${file}`);
  if (info.isDirectory()) {
    for (const name of (await readdir(file)).sort()) await collect(join(file, name));
  } else {
    assert.ok(info.isFile(), `Arquivo não suportado: ${file}`);
    const name = relative(source, file).split(sep).join("/");
    files[name] = await readFile(file);
  }
}
for (const name of ["module.json", "README.md", "module", "styles"]) await collect(join(source, name));
for (const name of [...manifest.esmodules, ...manifest.styles]) assert.ok(files[name], `Entrada ausente: ${name}`);
const { zipSync, unzipSync } = await import(process.env.NEXUS_FFLATE || "fflate");
const zip = zipSync(files, { level: 6, mtime: new Date(2000, 0, 1) });
const unpacked = unzipSync(zip);
for (const [name, bytes] of Object.entries(files)) assert.deepEqual(Buffer.from(unpacked[name]), bytes, name);
assert.deepEqual(JSON.parse(Buffer.from(unpacked["module.json"]).toString("utf8")), manifest);

const output = join(root, "dist");
await mkdir(join(output, "soundboard"), { recursive: true });
await writeFile(join(output, `${manifest.id}-${manifest.version}.zip`), zip);
await writeFile(join(output, "soundboard/module.json"), unpacked["module.json"]);
console.log(JSON.stringify({ result: "PASS", id: manifest.id, version: manifest.version, files: Object.keys(files).length, bytes: zip.length }));
