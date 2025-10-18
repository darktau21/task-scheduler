import { wait } from "./lib";
import { TaskRunner } from "./TaskRunner";

const runner = new TaskRunner({ concurrency: 2 });


async function main() {
  console.log("stats", runner.getStats());

  const task1 = runner.execute("task-1", async () => {
    console.log("task-1");
    await wait(1000);
    console.log("task-1 completed");
  });

  const task2 = runner.execute("task-2", async () => {
    console.log("task-2");
    await wait(1000);
    console.log("task-2 completed");
  });

  runner.execute("task-3", async () => {
    console.log("task-3");
    throw new Error("task-3 failed");
    await wait(2000);
    console.log("task-3 completed");
  });

  await Promise.all([task1, task2]);

  await runner.shutdown();

  console.log("stats", runner.getStats());
}

main()