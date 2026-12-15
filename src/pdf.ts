import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = workerUrl;

export async function validatePdf(file: File): Promise<void> {
  const task = getDocument({ data: await file.arrayBuffer() });
  task.onPassword = () => { void task.destroy(); };
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 20) throw new Error('PDF 最多支持 20 页，请拆分后发送。');
  } catch (error) {
    if (error instanceof Error && error.message.includes('PDF 最多')) throw error;
    throw new Error('PDF 无法读取，请确认文件完整且没有密码。');
  } finally { await task.destroy(); }
}
