import { getDocument, GlobalWorkerOptions, Util } from 'pdfjs-dist/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { parseBankPages } from './bankPdf.js';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function parseBankPdfFile(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error('PDF 超过 25 MB，请按较短期间重新导出。');
  const task = getDocument({ data: new Uint8Array(await file.arrayBuffer()), useSystemFonts: true, isEvalSupported: false });
  try {
    const document = await task.promise;
    if (document.numPages > 200) throw new Error('PDF 超过 200 页，请分段导出后导入。');
    const pages = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number), viewport = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      pages.push({ items: content.items.filter(item => item.str?.trim()).map(item => {
        const transform = Util.transform(viewport.transform, item.transform);
        return { str: item.str, x: transform[4], y: transform[5] };
      }) });
      page.cleanup();
    }
    return await parseBankPages(pages, file.name);
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('PDF 有打开密码，请先在本机解锁并另存后导入。');
    if (/[\u4e00-\u9fff]/.test(error.message)) throw error;
    throw new Error('PDF 无法读取或已损坏，请选择银行导出的完整文字版 PDF。');
  } finally { await task.destroy(); }
}
