import { expect, test, vi } from 'vitest';

vi.mock('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker', () => ({
  default: class {
    addEventListener() {}
  },
}));
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 200,
      destroy: async () => undefined,
      getPage: async () => ({
        getViewport: () => ({ width: 612, height: 792 }),
        getTextContent: async () => ({ items: [] }),
        cleanup: () => undefined,
      }),
    }),
  }),
}));

const { parsePdf } = await import('../../src/lib/pdf-parser');

test('quick pages share a progress step, and the last step is the last page', async () => {
  const steps: number[] = [];
  const pdf = new TextEncoder().encode('%PDF-1.7').buffer as ArrayBuffer;
  const result = await parsePdf(pdf, { onProgress: (done) => steps.push(done) });
  expect(result.pages).toHaveLength(200);
  expect(steps[0]).toBe(0);
  expect(steps.at(-1)).toBe(200);
  expect(steps.length).toBeLessThan(20);
});
