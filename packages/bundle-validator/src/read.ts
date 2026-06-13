import { promises as fs } from 'node:fs';
import path from 'node:path';
import yauzl from 'yauzl';
import { MANIFEST_FILENAME } from '@heads-extractor/bundle-schema';

export interface BundleSource {
  /** Map of relative POSIX path → file contents. */
  files: Map<string, Buffer>;
}

export async function readBundle(p: string): Promise<BundleSource> {
  const stat = await fs.stat(p);
  if (stat.isDirectory()) return readBundleDir(p);
  return readBundleZip(p);
}

async function readBundleDir(root: string): Promise<BundleSource> {
  const files = new Map<string, Buffer>();
  await walk(root, root, files);
  if (!files.has(MANIFEST_FILENAME)) {
    throw new Error(`bundle directory "${root}" does not contain ${MANIFEST_FILENAME}`);
  }
  return { files };
}

async function walk(root: string, dir: string, out: Map<string, Buffer>): Promise<void> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const ent of entries) {
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      await walk(root, full, out);
    } else if (ent.isFile()) {
      const rel = path.relative(root, full).split(path.sep).join('/');
      out.set(rel, await fs.readFile(full));
    }
  }
}

function readBundleZip(file: string): Promise<BundleSource> {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (err, zip) => {
      if (err || !zip) return reject(err ?? new Error('failed to open zip'));
      const files = new Map<string, Buffer>();
      zip.on('error', reject);
      zip.on('end', () => {
        if (!files.has(MANIFEST_FILENAME)) {
          reject(new Error(`bundle "${file}" does not contain ${MANIFEST_FILENAME}`));
          return;
        }
        resolve({ files });
      });
      zip.on('entry', (entry: yauzl.Entry) => {
        if (entry.fileName.endsWith('/')) {
          zip.readEntry();
          return;
        }
        if (entry.fileName.includes('..')) {
          reject(new Error(`unsafe path in bundle: ${entry.fileName}`));
          return;
        }
        zip.openReadStream(entry, (err2, stream) => {
          if (err2 || !stream) return reject(err2 ?? new Error('failed to read entry'));
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
          stream.on('error', reject);
        });
      });
      zip.readEntry();
    });
  });
}
