/**
 * Tiny priority queue that limits how many page renders run at once.
 * Lower priority value runs first (the viewer uses distance from the current
 * page), so the page you are looking at is never stuck behind prefetching.
 */
export interface QueueHandle { cancel: () => void }

interface Job {
  priority: number;
  run: () => Promise<void>;
  cancelled: boolean;
}

export class RenderQueue {
  private pending: Job[] = [];
  private running = 0;

  private readonly concurrency: number;

  constructor(concurrency = 2) {
    this.concurrency = concurrency;
  }

  add(priority: number, run: () => Promise<void>): QueueHandle {
    const job: Job = { priority, run, cancelled: false };
    this.pending.push(job);
    this.pending.sort((a, b) => a.priority - b.priority);
    this.pump();
    return { cancel: () => { job.cancelled = true; } };
  }

  get size(): number { return this.pending.length + this.running; }

  private pump(): void {
    while (this.running < this.concurrency && this.pending.length) {
      const job = this.pending.shift()!;
      if (job.cancelled) continue;
      this.running++;
      job.run().catch(() => { /* errors are handled by the job */ }).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }
}
