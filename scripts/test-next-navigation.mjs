import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";

const required = (name) => {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Defina ${name} no .env.local.`);
  return value;
};
const baseUrl = process.env.NEXT_TEST_BASE_URL?.trim() || "http://localhost:3100";
const chromePath = process.env.CHROME_PATH ||
  (process.platform === "win32"
    ? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
    : "/usr/bin/google-chrome");
const auth = createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
  auth: { autoRefreshToken: false, persistSession: false },
});
const { data, error } = await auth.auth.signInWithPassword({
  email: required("AUTH_TEST_SELLER_EMAIL"), password: required("AUTH_TEST_SELLER_PASSWORD"),
});
assert.ifError(error);
assert.ok(data.session);
const jar = new Map();
const ssr = createServerClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("NEXT_PUBLIC_SUPABASE_ANON_KEY"), {
  cookies: {
    getAll: () => [...jar].map(([name, value]) => ({ name, value })),
    setAll: (cookies) => cookies.forEach(({ name, value }) => jar.set(name, value)),
  },
});
const { error: cookieError } = await ssr.auth.setSession({
  access_token: data.session.access_token,
  refresh_token: data.session.refresh_token,
});
assert.ifError(cookieError);

const profile = await mkdtemp(join(tmpdir(), "quote-navigation-chrome-"));
const chrome = spawn(chromePath, [
  "--headless=new", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0",
  "--remote-allow-origins=*", `--user-data-dir=${profile}`, "about:blank",
], { stdio: "ignore" });
let socket;
try {
  let portFile;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try { portFile = await readFile(join(profile, "DevToolsActivePort"), "utf8"); break; }
    catch { await new Promise((resolve) => setTimeout(resolve, 100)); }
  }
  assert.ok(portFile, "Chrome DevTools não iniciou.");
  const port = Number(portFile.split(/\r?\n/)[0]);
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const target = targets.find((item) => item.type === "page");
  assert.ok(target);
  socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let commandId = 0;
  const pending = new Map();
  socket.onmessage = ({ data: message }) => {
    const response = JSON.parse(message);
    const callbacks = pending.get(response.id);
    if (!callbacks) return;
    pending.delete(response.id);
    if (response.error) callbacks.reject(new Error(response.error.message));
    else callbacks.resolve(response.result);
  };
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++commandId;
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params }));
  });
  await cdp("Emulation.setDeviceMetricsOverride", {
    width: 1440, height: 900, deviceScaleFactor: 1, mobile: false,
  });
  await cdp("Network.enable");
  await cdp("Page.enable");
  for (const [name, value] of jar) {
    const result = await cdp("Network.setCookie", { name, value, url: baseUrl });
    assert.ok(result.success);
  }
  const currentPath = async () => (await cdp("Runtime.evaluate", {
    expression: "location.pathname", returnByValue: true,
  })).result.value;
  const navigate = async (path) => {
    await cdp("Page.navigate", { url: new URL(path, baseUrl).href });
    for (let attempt = 0; attempt < 80 && await currentPath() !== path; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(await currentPath(), path, `A navegação não chegou a ${path}.`);
  };
  const clickLink = async (href) => {
    let clicked = false;
    for (let attempt = 0; attempt < 80 && !clicked; attempt += 1) {
      clicked = (await cdp("Runtime.evaluate", {
        expression: `(()=>{const a=[...document.querySelectorAll('a')].find(x=>new URL(x.href).pathname===${JSON.stringify(href)});if(!a)return false;a.click();return true})()`,
        returnByValue: true,
      })).result.value;
      if (!clicked) await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(clicked, `Não há link para ${href} na tela atual.`);
    for (let attempt = 0; attempt < 80 && await currentPath() !== href; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.equal(await currentPath(), href, `O clique não navegou para ${href}.`);
  };

  await navigate("/dashboard");
  await clickLink("/negotiations");
  await clickLink("/negotiations/new");
  await clickLink("/funnel");
  const detailPath = (await cdp("Runtime.evaluate", {
    expression: "[...document.querySelectorAll('a')].map(a=>new URL(a.href).pathname).find(p=>p.startsWith('/negotiations/')&&p!='/negotiations/new')||null",
    returnByValue: true,
  })).result.value;
  if (detailPath) await clickLink(detailPath);
  await navigate(`/propostas/${"0".repeat(64)}`);
  console.log("PASS: Chrome headless navegou via links entre dashboard, negociações, nova negociação, funil, detalhe disponível e proposta pública.");
} finally {
  socket?.close();
  if (process.platform === "win32") {
    spawnSync("taskkill.exe", ["/PID", String(chrome.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    chrome.kill();
  }
  const normalizedTemp = profile.toLowerCase();
  assert.ok(normalizedTemp.startsWith(tmpdir().toLowerCase()), "Perfil temporário fora da pasta temporária esperada.");
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try { await rm(profile, { recursive: true, force: true, maxRetries: 2, retryDelay: 200 }); break; }
    catch (cleanupError) {
      if (attempt === 9) throw cleanupError;
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
  }
}
