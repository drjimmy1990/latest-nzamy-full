export type ClientType = "individual" | "company" | "micro" | "government" | "ngo" | null;
// L-31 phase 2: an individual's plans step sits between 2 and 3 (clientSteps.ts).
export type { ClientStep as Step } from "./clientSteps";
