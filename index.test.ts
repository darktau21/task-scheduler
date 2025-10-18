import assert from 'node:assert';
import { beforeEach, describe, it } from 'node:test';
import { TaskRunner } from './TaskRunner';
import { wait } from './lib';

describe('TaskRunner', () => {

  it('should respect the concurrency limit', async () => {
    const scheduler = new TaskRunner({ concurrency: 2 });
    let currentlyRunning = 0;
    let maxRunning = 0;

    const task = async () => {
      currentlyRunning++;
      maxRunning = Math.max(maxRunning, currentlyRunning);
      await wait(50);
      currentlyRunning--;
    };

    const promises = Array.from({ length: 5 }).map((_, i) =>
      scheduler.execute(`task-${i}`, task)
    );

    await Promise.all(promises);

    assert.strictEqual(maxRunning, 2, 'Maximum concurrency should be 2');
    const stats = scheduler.getStats();
    assert.strictEqual(stats.executed, 5);
    assert.strictEqual(stats.started, 5);
    assert.strictEqual(stats.completed, 5);
  });

  it('should deduplicate concurrent tasks with the same key', async () => {
    const scheduler = new TaskRunner({ concurrency: 3 });
    let executionCount = 0;
    
    const task = async () => {
      executionCount++;
      await wait(50);
      return 'result';
    };

    const promises = [
      scheduler.execute('dedup-key', task),
      scheduler.execute('dedup-key', task),
      scheduler.execute('dedup-key', task),
    ];

    const results = await Promise.all(promises);

    assert.strictEqual(executionCount, 1, 'Task should only be executed once');
    assert.deepStrictEqual(results, ['result', 'result', 'result'], 'All promises should resolve with the same result');
    const stats = scheduler.getStats();
    assert.strictEqual(stats.executed, 1);
    assert.strictEqual(stats.deduplicated, 2);
    assert.strictEqual(stats.completed, 1);
  });

  it('should retry a failing task with exponential backoff', async () => {
    const scheduler = new TaskRunner({ concurrency: 1, maxRetries: 3, initialDelay: 10 });
    let attempts = 0;
    const task = async () => {
      attempts++;
      if (attempts < 3) {
        throw new Error('Temporary failure');
      }
      return 'success';
    };

    const startTime = Date.now();
    const result = await scheduler.execute('retry-key', task);
    const endTime = Date.now();
    
    const duration = endTime - startTime;

    assert.strictEqual(result, 'success');
    assert.strictEqual(attempts, 3, 'Task should be attempted 3 times');
    assert.ok(duration > (10 + 20), `Execution time ${duration}ms should be greater than sum of delays`);

    const stats = scheduler.getStats();
    assert.strictEqual(stats.retried, 2);
    assert.strictEqual(stats.completed, 1);
  });

  it('should fail a task after all retries are exhausted', async () => {
    const scheduler = new TaskRunner({ concurrency: 1, maxRetries: 2, initialDelay: 10 });
    let attempts = 0;
    const task = async () => {
      attempts++;
      throw new Error(`Failure ${attempts}`);
    };

    await assert.rejects(
      scheduler.execute('fail-key', task),
      /Failure 3/,
      'Promise should reject with the last error'
    );
    
    assert.strictEqual(attempts, 3, 'Task should be attempted 3 times (1 initial + 2 retries)');
    const stats = scheduler.getStats();
    assert.strictEqual(stats.retried, 2);
    assert.strictEqual(stats.failed, 1);
    assert.strictEqual(stats.completed, 0);
  });

  it('should handle graceful shutdown correctly', async () => {
    const scheduler = new TaskRunner({ concurrency: 1 });
    let task1Completed = false;
    let task2Started = false;

    const task1 = async () => {
      await wait(100);
      task1Completed = true;
    };
    const task2 = async () => {
      task2Started = true;
    };

    const promise1 = scheduler.execute('task-1', task1);
    const promise2 = scheduler.execute('task-2', task2);

    await wait(10);
    const shutdownPromise = scheduler.shutdown();

    await assert.rejects(
      scheduler.execute('task-3', async () => {}),
      /Scheduler is shutting down/,
      'New tasks should be rejected'
    );

    await assert.rejects(
      promise2,
      /Task canceled due to scheduler shutdown/,
      'Queued task should be canceled'
    );

    await shutdownPromise;

    assert.strictEqual(task1Completed, true, 'Active task should complete');
    assert.strictEqual(task2Started, false, 'Queued task should not start');

    await promise1;
    
    const stats = scheduler.getStats();
    assert.strictEqual(stats.executed, 2);
    assert.strictEqual(stats.started, 1);
    assert.strictEqual(stats.completed, 1);
    assert.strictEqual(stats.canceled, 1);
  });
});
