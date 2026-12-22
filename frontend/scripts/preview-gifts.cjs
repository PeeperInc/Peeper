const fs = require('node:fs/promises');
const path = require('node:path');
const sharp = require('sharp');

// Keep full originals for the viewer. Small cards need at most 2x64 physical pixels.
async function generate(source, target) {
  sharp.concurrency(1);
  sharp.cache(false);
  await fs.mkdir(target, { recursive: true });
  const manifest = {};
  const stats = { converted: 0, original: 0, preview: 0, skipped: 0 };
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    if (!entry.isFile() || !/\.(gif|png|webp|jpe?g)$/i.test(entry.name)) continue;
    const file = path.join(source, entry.name);
    const size = (await fs.stat(file)).size;
    if (size < 32768) continue;
    try {
      const key = require('node:crypto').createHash('sha256').update(await fs.readFile(file)).digest('hex') + '.webp';
      const cached = path.join(target, key);
      if (await fs.stat(cached).then(s => s.size > 0, () => false)) {
        manifest[entry.name] = key;
        continue;
      }
      const input = sharp(file, { animated: true, limitInputPixels: 80000000 });
      const meta = await input.metadata();
      const output = await input.resize(128, 128, { fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 84, effort: 2, loop: meta.loop, delay: meta.delay })
        .toBuffer();
      const check = await sharp(output, { animated: true }).metadata();
      if ((meta.pages || 1) !== (check.pages || 1) || output.length >= size) continue;
      await fs.writeFile(cached + '.part', output);
      await fs.rename(cached + '.part', cached);
      manifest[entry.name] = key;
      stats.converted++;
      stats.original += size;
      stats.preview += output.length;
    } catch { stats.skipped++; }
  }
  await fs.writeFile(path.join(target, 'manifest.json'), JSON.stringify(manifest));
  console.log(stats);
}
generate(...process.argv.slice(2)).catch(err => { console.error(err.message); process.exitCode = 1; });
