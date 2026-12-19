import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');
const indexPath = path.join(distDir, 'index.html');
const outPath = path.join(distDir, '声忆.html');

if (!fs.existsSync(indexPath)) {
  console.error('dist/index.html not found. Run `npm run build` first.');
  process.exit(1);
}

let html = fs.readFileSync(indexPath, 'utf-8');

// 内联所有本地 CSS 文件
html = html.replace(
  /<link\s+rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gi,
  (_match, href) => {
    const cssPath = path.join(distDir, href.replace(/^\.?\//, ''));
    const cssContent = fs.readFileSync(cssPath, 'utf-8');
    return `<style>\n${cssContent}\n</style>`;
  }
);

// 内联所有本地 JS 模块文件（file:// 下内联 module 无跨域限制）
html = html.replace(
  /<script\s+type="module"[^>]*src="([^"]+)"[^>]*><\/script>/gi,
  (_match, src) => {
    const jsPath = path.join(distDir, src.replace(/^\.?\//, ''));
    const jsContent = fs.readFileSync(jsPath, 'utf-8').replace(/<\/script/gi, '<\\/script');
    return `<script type="module">\n${jsContent}\n</script>`;
  }
);

fs.writeFileSync(outPath, html, 'utf-8');
const sizeKB = (fs.statSync(outPath).size / 1024).toFixed(1);
console.log(`Built single-file HTML: ${outPath} (${sizeKB} KB)`);
