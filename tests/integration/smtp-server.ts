import { createServer, type Socket } from "node:net";

/** What the server replies to a recipient or to the finished message; null = accept. */
type Rule = (step: "RCPT" | "DATA", address: string) => string | null;

export type ReceivedMail = { to: string; raw: string };

/** A tiny mail server on this machine, so email tests never leave it. */
export async function startMailServer() {
  const received: ReceivedMail[] = [];
  let rule: Rule = () => null;
  const sockets = new Set<Socket>();
  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    socket.on("error", () => {});
    let to = "";
    let data: string | null = null;
    let buffer = "";
    const say = (line: string) => socket.write(`${line}\r\n`);
    say("220 test ready");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (data !== null) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          data = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          const refusal = rule("DATA", to);
          if (!refusal) received.push({ to, raw: data });
          data = null;
          say(refusal ?? "250 accepted");
          continue;
        }
        const end = buffer.indexOf("\r\n");
        if (end < 0) return;
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        const command = line.slice(0, 4).toUpperCase();
        if (command === "RCPT") {
          to = /<(.*)>/.exec(line)?.[1] ?? "";
          say(rule("RCPT", to) ?? "250 ok");
        } else if (command === "DATA") {
          data = "";
          say("354 go ahead");
        } else if (command === "QUIT") {
          say("221 bye");
          socket.end();
        } else say("250 ok");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("no port");
  return {
    port: address.port,
    received,
    /** Changes how the server answers from now on. */
    answer: (next: Rule) => {
      rule = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy();
        server.close(() => resolve());
      }),
  };
}

/** The readable text of a message, with transfer encoding undone. */
export function mailText(raw: string): string {
  const decoded = raw
    .replace(/=\r\n/g, "")
    .replace(/((?:=[0-9A-F]{2})+)/g, (m) => Buffer.from(m.replace(/=/g, ""), "hex").toString("utf8"));
  // Encoded subjects: =?UTF-8?Q?...?= is covered above; =?UTF-8?B?...?= here.
  return decoded.replace(/=\?UTF-8\?B\?([^?]+)\?=/gi, (_, b64) => Buffer.from(b64, "base64").toString("utf8"));
}
