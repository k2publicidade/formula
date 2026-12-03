import { copyFile } from 'node:fs/promises';

const files = ['three.module.js', 'three.core.js'];
await Promise.all(files.map(file => copyFile(
  new URL('../node_modules/three/build/' + file, import.meta.url),
  new URL('../public/' + file, import.meta.url),
)));
