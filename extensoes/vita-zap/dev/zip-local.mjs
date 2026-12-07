// Gera um zip LOCAL do dist/ para entregar ao dono (copiar por cima da pasta da extensão). NÃO publica nada:
// não grava em client/public/vita-zap e não mexe em versao.json (isso é `npm run publicar`, só com aprovação do dono).
// Uso:  npm run build && node dev/zip-local.mjs <saida.zip>
// O zip é o mesmo que o `criarZip` de dev/publicar.mjs faz (determinístico, manifest.json na raiz).

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { criarZip } from './publicar.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(RAIZ, 'dist');

function listar(dir) {
  return readdirSync(dir)
    .sort()
    .flatMap((n) => {
      const p = join(dir, n);
      return statSync(p).isDirectory() ? listar(p) : [p];
    });
}

const saida = process.argv[2];
if (!saida) {
  console.error('Uso: node dev/zip-local.mjs <saida.zip>   (rode `npm run build` antes)');
  process.exit(1);
}
let manifesto;
try {
  manifesto = JSON.parse(readFileSync(join(DIST, 'manifest.json'), 'utf8'));
} catch {
  console.error('dist/manifest.json não existe: rode `npm run build` antes.');
  process.exit(1);
}
if (!manifesto.key) {
  console.error('dist/manifest.json sem "key": o ID da extensão mudaria. Abortado.');
  process.exit(1);
}
const arquivos = listar(DIST).map((p) => ({ nome: relative(DIST, p).split('\\').join('/'), dados: readFileSync(p) }));
const zip = criarZip(arquivos);
const destino = resolve(saida);
mkdirSync(dirname(destino), { recursive: true });
writeFileSync(destino, zip);
console.log(`Zip local: vita-zap ${manifesto.version}, ${arquivos.length} arquivos, ${(zip.length / 1024).toFixed(0)} KB -> ${destino}`);
