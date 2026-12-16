// Pipe-friendly CLI search (`npx wikivectors search "q1" ["q2" ...]`).
// Delegates to shared CLI implementation in ./cli.js.
import { runCliCommand } from "./cli.js";

export function runCliSearch(argv, io) {
  return runCliCommand("search", argv, io);
}
