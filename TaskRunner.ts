import { randomInRange, wait } from "./lib";

type TaskRunnerOptions = {
  concurrency: number;
  maxRetries?: number;
  initialDelay?: number;
}

type TaskRunnerStats = {
  executed: number;
  started: number;
  deduplicated: number;
  retried: number;
  completed: number;
  failed: number;
  canceled: number;
}

type TaskWrapper<T> = {
  key: string;
  handler: () => Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (error: Error) => void;
  attempt: number;
  abortController: AbortController;
}

export class TaskRunner<T> {
  private queue: TaskWrapper<T>[] = [];
  private activeCount = 0;
  private inFlight = new Map<string, Promise<T>>();
  private isShuttingDown = false;
  private shutdownPromise: Promise<void> | null = null;
  private shutdownResolve: (() => void) | null = null;
  private readonly options: TaskRunnerOptions;
  private readonly stats: TaskRunnerStats = {
    executed: 0,
    started: 0,
    deduplicated: 0,
    retried: 0,
    completed: 0,
    failed: 0,
    canceled: 0,
  };

  constructor(options: TaskRunnerOptions) {
    if (options.concurrency <= 0) {
      throw new Error("Concurrency must be greater than 0.");
    }
    this.options = {
      maxRetries: 3,
      initialDelay: 100,
      ...options,
    };
  }

  public execute(key: string, handler: () => Promise<T>, abortController: AbortController = new AbortController()): Promise<T> {
    if (this.isShuttingDown) {
      return Promise.reject(new Error("Scheduler is shutting down. No new tasks accepted."));
    }

    if (this.inFlight.has(key)) {
      this.stats.deduplicated++;
      return this.inFlight.get(key)!;
    }

    const taskPromise = new Promise<T>((resolve, reject) => {
      const wrapper: TaskWrapper<T> = {
        key,
        handler,
        resolve,
        reject,
        attempt: 0,
        abortController,
      };
      this.stats.executed++;
      this.queue.push(wrapper);
    }).finally(() => {
      this.inFlight.delete(key);
    });

    this.inFlight.set(key, taskPromise);
    
    // Запускаем процессинг следующей задачи после завершения этой функции и возврата промиса
    process.nextTick(() => this.tryProcessNext());

    return taskPromise;
  }

  public shutdown(): Promise<void> {
    if (this.isShuttingDown) {
      return this.shutdownPromise!;
    }
    this.isShuttingDown = true;
    
    const waitingTasks = this.queue.splice(0, this.queue.length);
    for (const task of waitingTasks) {
      task.reject(new Error("Task canceled due to scheduler shutdown."));
      this.stats.canceled++;
      this.inFlight.delete(task.key);
    }

    if (this.activeCount === 0) {
      return Promise.resolve();
    }

    if (!this.shutdownPromise) {
        this.shutdownPromise = new Promise((resolve) => {
            this.shutdownResolve = resolve;
        });
    }

    return this.shutdownPromise;
  }

  public getStats(): Readonly<TaskRunnerStats> {
    return { ...this.stats };
  }

  private tryProcessNext(): void {
    if (this.isShuttingDown || this.activeCount >= this.options.concurrency || this.queue.length === 0) {
      return;
    }

    const taskWrapper = this.queue.shift()!;
    this.activeCount++;
    this.stats.started++;

    this.executeTask(taskWrapper);
  }

  private async executeTask(wrapper: TaskWrapper<T>): Promise<void> {
    try {
      const result = await wrapper.handler();
      wrapper.resolve(result);
      this.stats.completed++;
    } catch (error) {
      if (wrapper.attempt >= this.options.maxRetries!) {
        wrapper.reject(error instanceof Error ? error : new Error(String(error)));
        this.stats.failed++;
      } else {
        this.stats.retried++;
        wrapper.attempt++;
        
        const delay = this.options.initialDelay! * Math.pow(2, wrapper.attempt - 1);
        // Рандомный разброс, чтобы избежать ситуации, когда много упавших задач заретраились одновременно и упали снова (например при обращении к бд)
        const jitter = delay * 0.1 * randomInRange(0, 2);
        
        await wait(delay + jitter);
        
        this.queue.unshift(wrapper);
      }
    } finally {
        this.activeCount--;
        
        if (this.isShuttingDown && this.activeCount === 0 && this.shutdownResolve) {
            this.shutdownResolve();
        } else {
            this.tryProcessNext();
        }
    }
  }
}
