/// <reference lib="webworker" />
import { runProcess, type EditParams } from './pipeline';

self.onmessage = async (e: MessageEvent<{ id: number; blob: Blob; params: EditParams }>) => {
  const { id, blob, params } = e.data;
  try {
    const result = await runProcess(blob, params);
    (self as unknown as Worker).postMessage({ id, result });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id, error: String((err as Error)?.message ?? err) });
  }
};
