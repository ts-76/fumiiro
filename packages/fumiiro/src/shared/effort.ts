// Reasoning levels accepted by --effort, REST and MCP.
export const efforts = ["low", "medium", "high", "xhigh"] as const;
export type Effort = (typeof efforts)[number];
