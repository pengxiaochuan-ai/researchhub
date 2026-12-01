import { AsyncLocalStorage } from 'node:async_hooks';

export function createKnowledgeImportProgress() {
  const execution = new AsyncLocalStorage();

  function attach(queue) {
    const process = queue.process.bind(queue);
    const progress = queue.progress.bind(queue);
    const status = queue.status.bind(queue);

    queue.process = (taskId) => execution.run({ progress }, () => process(taskId));
    queue.progress = (claim, stage, percent) => {
      const current = execution.getStore();
      if (current) current.parsingClaim = stage === 'parsing' ? claim : undefined;
      // The native worker calls this just before preparing the draft index.
      return progress(claim, stage === 'creating_draft' ? 'indexing' : stage, percent);
    };
    queue.status = async (...args) => (await status(...args)).map(task => {
      if (task.status === 'failed') return { ...task, stage: 'failed' };
      const pages = /^parsing:(\d+):(\d+)$/.exec(task.stage);
      if (!pages) return task;
      return { ...task, stage: 'parsing', parsedPages: Number(pages[1]), totalPages: Number(pages[2]) };
    });

  }

  async function report(parsedPages, totalPages) {
    const current = execution.getStore();
    if (current?.parsingClaim) {
      const percent = 45 + Math.floor(parsedPages / totalPages * 29);
      await current.progress(current.parsingClaim, `parsing:${parsedPages}:${totalPages}`, percent);
    }
  }

  return { attach, report };
}
