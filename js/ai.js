// Plenum AI: one call for every provider, key auto-detection, model lists, and the built-in AI
// through Plenum-server. With your own key, calls go straight from this browser to the provider.
import {PROMPTS} from "./prompts.js";

const CFG = window.PLENUM_CONFIG || {};

const openaiLike = (base, name) => ({name, base, kind: "openai"});
export const PROVIDERS = {
  anthropic: {name: "Anthropic", base: "https://api.anthropic.com/v1", kind: "anthropic"},
  openai: openaiLike("https://api.openai.com/v1", "OpenAI"),
  google: {name: "Google Gemini", base: "https://generativelanguage.googleapis.com/v1beta", kind: "google"},
  openrouter: openaiLike("https://openrouter.ai/api/v1", "OpenRouter"),
  groq: openaiLike("https://api.groq.com/openai/v1", "Groq"),
  xai: openaiLike("https://api.x.ai/v1", "xAI"),
  deepseek: openaiLike("https://api.deepseek.com/v1", "DeepSeek"),
  mistral: openaiLike("https://api.mistral.ai/v1", "Mistral")
};

// Which providers a key could belong to, most likely first.
function candidates(key) {
  if (/^sk-ant-/.test(key)) return ["anthropic"];
  if (/^sk-or-/.test(key)) return ["openrouter"];
  if (/^AIza[0-9A-Za-z_-]{30,}$/.test(key)) return ["google"];
  if (/^gsk_/.test(key)) return ["groq"];
  if (/^xai-/.test(key)) return ["xai"];
  if (/^sk-(proj|svcacct|admin)-/.test(key)) return ["openai"];
  if (/^sk-[0-9a-f]{32}$/.test(key)) return ["deepseek", "openai"];
  if (/^sk-/.test(key)) return ["openai", "deepseek"];
  if (/^[A-Za-z0-9]{32}$/.test(key)) return ["mistral"];
  return ["openai", "mistral", "deepseek"];
}

const NOT_CHAT = /embed|whisper|tts|audio|realtime|transcribe|moderation|dall-e|image|davinci|babbage|search|guard|rerank|ocr|computer-use|codex|aqa|imagen|veo|learnlm|live/i;
const VISION = {
  anthropic: () => true,
  google: () => true,
  openai: id => /gpt-4o|gpt-4\.1|gpt-5|^o3|^o4|chatgpt-4o/.test(id),
  openrouter: () => false,
  groq: id => /llama-4|vision|maverick|scout/.test(id),
  xai: id => /vision|grok-4/.test(id),
  deepseek: () => false,
  mistral: id => /pixtral|mistral-medium|mistral-small-2(5|6)|mistral-large-2(5|6)/.test(id)
};
const BEST = {
  anthropic: [/sonnet/, /opus/],
  openai: [/^gpt-5(\.\d)?$/, /^gpt-5/, /^gpt-4\.1$/, /^gpt-4o$/],
  google: [/gemini-[\d.]+-pro$/, /gemini-[\d.]+-pro/, /gemini-[\d.]+-flash$/],
  openrouter: [/^anthropic\/claude-sonnet/, /^openai\/gpt-5/, /^google\/gemini-[\d.]+-pro/],
  groq: [/llama-4-maverick/, /llama-3\.3-70b/],
  xai: [/^grok-4/],
  deepseek: [/deepseek-chat/],
  mistral: [/mistral-large-latest/, /pixtral-large-latest/, /mistral-medium/]
};

async function getJSON(url, headers) {
  let r;
  try { r = await fetch(url, {headers}); }
  catch (e) { const err = new Error("network"); err.code = "network"; throw err; }
  if (r.status === 401 || r.status === 403) { const err = new Error("refused"); err.code = "refused"; throw err; }
  if (!r.ok) { const err = new Error("http " + r.status); err.code = "http"; throw err; }
  return r.json();
}

function authHeaders(p, key) {
  if (p === "anthropic") return {"x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true"};
  if (p === "google") return {"x-goog-api-key": key};
  return {"Authorization": "Bearer " + key};
}

async function listModels(p, key) {
  const P = PROVIDERS[p], h = authHeaders(p, key);
  let list = [];
  if (p === "anthropic") {
    const j = await getJSON(P.base + "/models?limit=100", h);
    list = j.data.map(m => ({id: m.id, label: m.display_name || m.id}));
  } else if (p === "google") {
    const j = await getJSON(P.base + "/models?pageSize=200", h);
    list = j.models.filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => ({id: m.name.replace(/^models\//, ""), label: m.displayName || m.name})).filter(m => /gemini/.test(m.id));
  } else if (p === "openrouter") {
    await getJSON(P.base + "/key", h);                    // proves the key works
    const j = await getJSON(P.base + "/models", {});
    list = j.data.filter(m => (m.architecture?.output_modalities || ["text"]).includes("text"))
      .map(m => ({id: m.id, label: m.name || m.id, vision: (m.architecture?.input_modalities || []).includes("image"), created: m.created}));
  } else {
    const j = await getJSON(P.base + "/models", h);
    list = (j.data || []).map(m => ({id: m.id, label: m.id, created: m.created}));
  }
  list = list.filter(m => !NOT_CHAT.test(m.id));
  if (list.some(m => m.created)) list.sort((a, b) => (b.created || 0) - (a.created || 0));
  for (const m of list) if (m.vision === undefined) m.vision = VISION[p](m.id);
  const pick = (BEST[p] || []).map(re => list.find(m => re.test(m.id))).find(Boolean) || list[0];
  if (pick) pick.recommended = true;
  return list;
}

// Find the provider from the key alone and fetch its models.
export async function detectKey(key) {
  key = key.trim();
  let last = null;
  for (const p of candidates(key)) {
    try {
      const models = await listModels(p, key);
      if (models.length) return {provider: p, name: PROVIDERS[p].name, models};
    } catch (e) { last = e; if (e.code === "refused" && candidates(key).length === 1) break; }
  }
  const err = new Error(last?.code === "refused" ? "refused" : last?.code === "network" ? "network" : "unknown");
  err.code = err.message;
  throw err;
}

function extractJSON(t) {
  const s = t.indexOf("{"), e = t.lastIndexOf("}");
  if (s < 0 || e < s) throw new Error("The AI did not return the expected data. Try again or choose another model.");
  return JSON.parse(t.slice(s, e + 1));
}

async function post(url, headers, body) {
  let r;
  try { r = await fetch(url, {method: "POST", headers: {"Content-Type": "application/json", ...headers}, body: JSON.stringify(body)}); }
  catch (e) { throw new Error("Could not reach the AI provider from this browser. Check the connection, or choose another provider."); }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 || r.status === 403) throw new Error("The provider refused the key. Check it in Settings.");
  if (r.status === 429) throw new Error("The provider says you have hit a rate or spending limit. Wait a little, or check your plan.");
  if (!r.ok) throw new Error("The AI provider returned an error (" + r.status + "): " + (j.error?.message || j.message || "no details") + ".");
  return j;
}

// One call. input = {text, images: [{mime, data(base64)}]}
async function callDirect(byok, system, input, maxTokens) {
  const {provider: p, key, model} = byok, P = PROVIDERS[p], h = authHeaders(p, key);
  const imgs = input.images || [];
  if (P.kind === "anthropic") {
    const content = [...imgs.map(i => ({type: "image", source: {type: "base64", media_type: i.mime, data: i.data}})), {type: "text", text: input.text}];
    const j = await post(P.base + "/messages", h, {model, max_tokens: maxTokens, system, messages: [{role: "user", content}]});
    return (j.content || []).filter(c => c.type === "text").map(c => c.text).join("");
  }
  if (P.kind === "google") {
    const parts = [...imgs.map(i => ({inline_data: {mime_type: i.mime, data: i.data}})), {text: input.text}];
    const j = await post(P.base + "/models/" + encodeURIComponent(model) + ":generateContent", h,
      {systemInstruction: {parts: [{text: system}]}, contents: [{role: "user", parts}], generationConfig: {maxOutputTokens: maxTokens}});
    return (j.candidates?.[0]?.content?.parts || []).map(x => x.text || "").join("");
  }
  const content = imgs.length ? [{type: "text", text: input.text}, ...imgs.map(i => ({type: "image_url", image_url: {url: `data:${i.mime};base64,${i.data}`}}))] : input.text;
  const body = {model, messages: [{role: "system", content: system}, {role: "user", content}]};
  if (p !== "openai") body.max_tokens = maxTokens;
  const j = await post(P.base + "/chat/completions", h, body);
  return j.choices?.[0]?.message?.content || "";
}

async function callServer(code, task, input) {
  if (!CFG.serverUrl) throw new Error("The built-in AI is not set up for this copy of Plenum. Use your own key in Settings.");
  let r;
  try {
    r = await fetch(CFG.serverUrl.replace(/\/$/, "") + "/v1/ai", {method: "POST", headers: {"Content-Type": "application/json"},
      body: JSON.stringify({task, code, input})});
  } catch (e) { throw new Error("Could not reach the Plenum server. Check the connection and try again."); }
  const j = await r.json().catch(() => ({}));
  if (j.error === "denied") throw new Error("This access code is not valid. Ask the person who invited you for a new one.");
  if (j.error === "quota") throw new Error(`You have used today's ${j.limit || ""} built-in AI requests. They reset at midnight UTC, or switch to your own key.`);
  if (j.error === "busy") throw new Error("Too many wrong codes from this network. Try again in an hour.");
  if (!r.ok || j.error) throw new Error("The Plenum server could not finish this request" + (j.detail ? ": " + j.detail : ".") );
  return j;
}

export async function serverStatus(code) {
  if (!CFG.serverUrl) return {ok: false, reason: "none"};
  try {
    const r = await fetch(CFG.serverUrl.replace(/\/$/, "") + "/v1/status", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({code})});
    return await r.json();
  } catch (e) { return {ok: false, reason: "network"}; }
}

const MAXTOK = {review: 2500, read_plan: 6000, report: 3000, report_client: 1500, edit: 800};
const JSONTASK = {read_plan: true, edit: true};

// settings = {mode: "builtin"|"own", code, byok:{provider,key,model}}
export async function runAI(settings, task, input) {
  let text, used;
  if (settings.mode === "own") {
    if (!settings.byok?.key) throw new Error("Add your AI key in Settings first.");
    text = await callDirect(settings.byok, PROMPTS[task], input, MAXTOK[task]);
    used = settings.byok.label || settings.byok.model;
  } else {
    if (!settings.code) throw new Error("Enter your access code in Settings to use the built-in AI.");
    const j = await callServer(settings.code, task, input);
    text = j.text; used = "Built-in AI" + (j.left !== undefined ? ` (${j.left} left today)` : "");
  }
  if (!text) throw new Error("The AI returned an empty answer. Try again.");
  return {text, data: JSONTASK[task] ? extractJSON(text) : null, used};
}
