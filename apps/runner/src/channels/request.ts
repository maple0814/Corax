import { request } from "node:https";
import { ChannelFailure } from "./store.js";
export type Call = (
  host: string,
  path: string,
  signal: AbortSignal,
  body?: object,
  headers?: Record<string, string>,
) => Promise<unknown>;
export const call: Call = async (host, path, signal, body, headers) => {
  const form = body instanceof URLSearchParams;
  const content = form ? body.toString() : JSON.stringify(body);
  const timer = AbortSignal.any([
    signal,
    AbortSignal.timeout(path.endsWith("/getUpdates") ? 35000 : 10000),
  ]);
  return new Promise((resolve, reject) => {
    const fail = () => reject(new ChannelFailure("channel_network"));
    const req = request(
      {
        hostname: host,
        path,
        method: body ? "POST" : "GET",
        agent: false,
        signal: timer,
        headers: {
          "content-type": form
            ? "application/x-www-form-urlencoded"
            : "application/json",
          ...headers,
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ((status < 200 || status >= 300) && !(form && status === 400)) {
          res.destroy();
          reject(
            new ChannelFailure(
              status === 409 && host === "api.telegram.org"
                ? "channel_webhook"
                : status === 429
                  ? "channel_limit"
                  : status >= 500
                    ? "channel_network"
                    : "channel_auth",
            ),
          );
          return;
        }
        const parts: Buffer[] = [];
        let size = 0;
        res.on("error", fail);
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > 512 * 1024) {
            reject(new ChannelFailure("channel_response"));
            res.destroy();
            return;
          }
          parts.push(chunk);
        });
        res.once("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(parts).toString("utf8")));
          } catch {
            reject(new ChannelFailure("channel_response"));
          }
        });
      },
    );
    req.once("error", fail);
    req.end(content);
  });
};
