import { execFileSync } from 'node:child_process';
import { readFile, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

// Scan the proposed tracked tree, not ignored runtime files. Stage files first.
const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const patterns = [/\/Users\/[a-z][\w.-]+/i,
  /\b(?:sk-(?:proj-)?[A-Za-z0-9_-]{24,}|gh[pousr]_[A-Za-z0-9]{25,})\b/,
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/];
let failures=[];let images=0;const manifest=[];
for(const file of files) {
  if(/^(?:reports|outputs|\.wrangler|\.storygen-local|node_modules|dist|\.claude)\//.test(file) || /(?:^|\/)\.env|(?:^|\/)\.dev\.vars(?!\.example$)/.test(file)) failures.push(`${file}: private path`);
  const info=await lstat(file);if(info.isSymbolicLink()){failures.push(`${file}: symlink`);continue;}
  const bytes=await readFile(file);
  if(patterns.some(p=>p.test(file)))failures.push(`${file}: private identifier in path`);
  if(/\.(?:webp|png|jpg|jpeg)$/.test(file)) {images++;const m=await sharp(bytes).metadata();if(m.exif||m.xmp||m.iptc)failures.push(`${file}: embedded metadata`);manifest.push({file,sha256:createHash('sha256').update(bytes).digest('hex')});}
  else if(patterns.some(p=>p.test(bytes.toString('utf8'))))failures.push(`${file}: private identifier or credential pattern`);
}
if(failures.length){console.error(failures.join('\n'));process.exitCode=1;}else console.log(`Public audit passed: ${files.length} tracked files, ${images} image files; no flagged local paths, credentials, runtime paths, links or embedded image metadata.`);
