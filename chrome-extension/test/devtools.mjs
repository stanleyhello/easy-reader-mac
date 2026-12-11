import { spawn } from "node:child_process";
import { once, EventEmitter } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

export async function launchChrome({ disableGPU = false } = {}) {
  const executable = process.env.CHROME_BIN ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const folder = await mkdtemp(join(tmpdir(), "easy-reader-chrome-"));
  const chrome = spawn(executable, [
    "--headless=new",
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-background-networking",
    "--no-proxy-server",
    "--host-resolver-rules=MAP * ~NOTFOUND",
    "--remote-debugging-pipe",
    "--enable-unsafe-extension-debugging",
    ...(disableGPU ? ["--disable-gpu"] : []),
    "--window-size=1120,820",
    `--user-data-dir=${folder}`,
    "about:blank",
  ], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  let stderr = "";
  chrome.stderr.on("data", (chunk) => { stderr = (stderr + chunk).slice(-4000); });

  const events = new EventEmitter();
  const pending = new Map();
  let nextId = 0;
  let input = "";
  chrome.stdio[4].setEncoding("utf8");
  chrome.stdio[4].on("data", (chunk) => {
    input += chunk;
    let end;
    while ((end = input.indexOf("\0")) >= 0) {
      const message = JSON.parse(input.slice(0, end));
      input = input.slice(end + 1);
      const job = pending.get(message.id);
      if (job) {
        pending.delete(message.id);
        clearTimeout(job.timer);
        if (message.error) job.reject(new Error(`${job.method}: ${message.error.message}`));
        else job.resolve(message.result);
      } else if (message.method) {
        events.emit(message.method, message.params, message.sessionId);
      }
    }
  });
  function fail(error) {
    for (const job of pending.values()) {
      clearTimeout(job.timer);
      job.reject(error);
    }
    pending.clear();
  }
  chrome.on("error", fail);
  chrome.on("exit", (code, signal) => fail(new Error(`Chrome exited with ${code ?? signal}\n${stderr}`)));

  function send(method, params = {}, sessionId) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chrome timed out on ${method}\n${stderr}`));
      }, 15_000);
      pending.set(id, { method, resolve, reject, timer });
      chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0", (error) => {
        if (error) fail(error);
      });
    });
  }

  async function attach(targetId) {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    await send("Runtime.enable", {}, sessionId);
    const call = (method, params) => send(method, params, sessionId);
    return {
      sessionId, targetId, call,
      async eval(expression) {
        const result = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
        if (result.exceptionDetails) {
          throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
        }
        return result.result.value;
      },
      async click(x, y) {
        await call("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await call("Input.dispatchMouseEvent", { type: "mousePressed", button: "left", buttons: 1, clickCount: 1, x, y });
        await call("Input.dispatchMouseEvent", { type: "mouseReleased", button: "left", buttons: 0, clickCount: 1, x, y });
      },
    };
  }

  async function close() {
    if (chrome.exitCode === null && chrome.signalCode === null) {
      const exit = once(chrome, "close");
      try {
        await send("Browser.close");
      } catch {
        chrome.kill("SIGTERM");
      }
      await Promise.race([exit, wait(2000)]);
    }
    await rm(folder, { force: true, recursive: true, maxRetries: 4, retryDelay: 200 });
  }
  return { send, attach, events, folder, close };
}

export async function until(check, label, timeout = 15_000) {
  const start = performance.now();
  let last;
  while (performance.now() - start < timeout) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      last = error;
    }
    await wait(60);
  }
  throw new Error(`Timed out waiting for ${label}${last ? `: ${last.message}` : ""}`);
}
