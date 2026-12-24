import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import "../setup-emulator";

import { cronSecret, merchant, publicUrl } from "./settings";

/*
 * Builds the app for production and runs it against the emulators, so the
 * end-to-end tests talk to what would really be deployed. The build goes to
 * .next-e2e, beside the normal one. E2E_REUSE_BUILD=1 keeps it for the next
 * run while working on the tests themselves.
 */
const root = fileURLToPath(new URL("../..", import.meta.url));
const dist = join(root, ".next-e2e");
const next = join(root, "node_modules/next/dist/bin/next");
const reuse = process.env.E2E_REUSE_BUILD === "1";
const PROJECT = "demo-handy-ceylon";

declare module "vitest" {
  export interface ProvidedContext {
    baseUrl: string;
    serverLog: string;
  }
}

/** Every setting this computer's .env files hold, emptied: tests never see a real key. */
function withoutLocalSettings(): Record<string, string> {
  const names = readdirSync(root)
    .filter((f) => f.startsWith(".env"))
    .flatMap((f) => [...readFileSync(join(root, f), "utf8").matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)].map((m) => m[1]));
  return Object.fromEntries(names.map((name) => [name, ""]));
}

function settings(): NodeJS.ProcessEnv {
  const { FIREBASE_AUTH_EMULATOR_HOST, FIRESTORE_EMULATOR_HOST, FIREBASE_STORAGE_EMULATOR_HOST } = process.env;
  return {
    ...process.env,
    ...withoutLocalSettings(),
    NODE_ENV: "production",
    NEXT_TELEMETRY_DISABLED: "1",
    NEXT_DIST_DIR: ".next-e2e",
    FIREBASE_AUTH_EMULATOR_HOST,
    FIRESTORE_EMULATOR_HOST,
    FIREBASE_STORAGE_EMULATOR_HOST,
    NEXT_PUBLIC_USE_FIREBASE_EMULATORS: "true",
    NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: `${PROJECT}.firebaseapp.com`,
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: PROJECT,
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: `${PROJECT}.appspot.com`,
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "1",
    NEXT_PUBLIC_FIREBASE_APP_ID: "1:1:web:1",
    FIREBASE_ADMIN_PROJECT_ID: PROJECT,
    PAYMENTS_MODE: "sandbox",
    PAYHERE_MERCHANT_ID: merchant.merchantId,
    PAYHERE_MERCHANT_SECRET: merchant.merchantSecret,
    PAYMENTS_PUBLIC_URL: publicUrl,
    PLATFORM_COMMISSION_PERCENT: "10",
    APP_PUBLIC_URL: publicUrl,
    CRON_SECRET: cronSecret,
  };
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

const finished = (child: ChildProcess) => new Promise<number | null>((resolve) => child.once("exit", resolve));

async function build(env: NodeJS.ProcessEnv, log: number) {
  // Next.js points this generated file at the folder it last built.
  const types = join(root, "next-env.d.ts");
  const before = existsSync(types) ? readFileSync(types) : null;
  try {
    const code = await finished(spawn(process.execPath, [next, "build"], { cwd: root, env, stdio: ["ignore", log, log] }));
    if (code !== 0) throw new Error("the production build failed");
  } finally {
    if (before) writeFileSync(types, before);
  }
}

export default async function setup({ provide }: { provide: (key: "baseUrl" | "serverLog", value: string) => void }) {
  const { resetEmulators, seedCatalogue } = await import("../integration/helpers");
  await resetEmulators();
  await seedCatalogue();

  const env = settings();
  const logFile = join(tmpdir(), "handy-ceylon-e2e-server.log");
  rmSync(logFile, { force: true });
  const log = openSync(logFile, "a");
  let server: ChildProcess | null = null;
  const stop = async () => {
    if (server && server.exitCode === null) {
      const gone = finished(server);
      server.kill();
      await gone;
    }
    closeSync(log);
    if (!reuse) rmSync(dist, { recursive: true, force: true });
  };

  try {
    if (!reuse || !existsSync(join(dist, "BUILD_ID"))) await build(env, log);
    const port = await freePort();
    const baseUrl = `http://localhost:${port}`;
    // Vercel's functions refuse require() of an ES module; without this flag Node allows it and hides the crash.
    const node = ["--no-experimental-require-module", next, "start", "-H", "localhost", "-p", String(port)];
    server = spawn(process.execPath, node, { cwd: root, env, stdio: ["ignore", log, log] });
    for (let tries = 0; ; tries++) {
      const up = await fetch(`${baseUrl}/robots.txt`).then((r) => r.ok, () => false);
      if (up) break;
      if (tries > 150 || server.exitCode !== null) throw new Error("the app didn't start");
      await new Promise((r) => setTimeout(r, 200));
    }
    provide("baseUrl", baseUrl);
    provide("serverLog", logFile);
  } catch (error) {
    await stop();
    console.error(readFileSync(logFile, "utf8").slice(-4000));
    throw error;
  }
  return stop;
}
