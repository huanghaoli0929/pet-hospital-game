// Minimal Node typings for tools/*.ts (no @types/node dependency). Extend only as needed.
declare module 'node:fs' {
  export function readFileSync(path: string, enc: 'utf8'): string;
  export function readFileSync(path: string): Uint8Array;
  export function existsSync(path: string): boolean;
  export function readdirSync(path: string, opts?: { recursive: boolean }): string[];
  export function createReadStream(path: string): { pipe(dest: unknown): void; on(ev: 'error', cb: () => void): void };
  export function statSync(path: string, opts: { throwIfNoEntry: false }): { isFile(): boolean } | undefined;
}
declare module 'node:path' {
  export function join(...p: string[]): string;
  export function resolve(...p: string[]): string;
  export function extname(p: string): string;
  export const sep: string;
}
declare module 'node:http' {
  interface Req { url?: string }
  interface Res { writeHead(code: number, headers?: Record<string, string>): Res; end(body?: string): void }
  export function createServer(fn: (req: Req, res: Res) => void): { listen(port: number, cb?: () => void): void };
}
declare module 'node:test' {
  export function test(name: string, fn: () => void | Promise<void>): void;
  export function test(name: string, opts: { todo?: string | boolean; skip?: string | boolean }, fn?: () => void): void;
}
declare module 'node:crypto' {
  export function createHash(alg: 'sha256'): { update(d: Uint8Array | string): { digest(enc: 'hex'): string } };
}
declare module 'node:assert/strict' {
  const assert: {
    equal(a: unknown, b: unknown, msg?: string): void;
    deepEqual(a: unknown, b: unknown, msg?: string): void;
    ok(v: unknown, msg?: string): void;
  };
  export default assert;
}
declare const process: { exit(code?: number): never; argv: string[]; env: Record<string, string | undefined> };
interface ImportMeta { dirname: string; filename: string }

declare module 'node:child_process' {
  export function spawnSync(cmd: string, args: string[], opts?: { encoding: 'utf8' }): { status: number | null; stdout: string; stderr: string };
}
