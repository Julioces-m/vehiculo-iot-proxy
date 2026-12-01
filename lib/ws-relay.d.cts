import type { Server } from "node:http";

export function createRelay(options?: {
  base?: string;
  secret?: string;
  allowedOrigin?: string;
}): Server;
