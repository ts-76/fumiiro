import { createArkor, createTrainer } from "arkor";

export const arkor = createArkor({
  trainer: createTrainer({
    name: "offline-smoke",
    model: "local:tiny",
    dataset: { type: "local", path: "train.jsonl" },
    datasetFormat: { type: "chatml" },
    maxSteps: 2,
    dryRun: true,
    callbacks: {
      onLog: ({ step, loss }) => {
        console.log("step", step, "loss", loss);
      },
    },
  }),
});
