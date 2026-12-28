// Reads ComfyUI data from PNG files. Everything stays local; nothing is sent anywhere.
// Files can be broken or made to cause trouble, so the amount of text and work per image is limited.
const ComfyMeta = {
  MAX_TEXT: 32 * 1024 * 1024, // bytes of ComfyUI text read from one image, after decompression
  MAX_STEPS: 200000, // links followed when looking for a prompt

  // Walks the PNG chunks and returns { width, height, text: { prompt, workflow, ... } }
  async readPng(blob) {
    // ComfyUI's data normally fits in the first 64 kB, so one read per image is enough
    const WINDOW = 65536;
    let from = 0, buf = new Uint8Array(await blob.slice(0, WINDOW).arrayBuffer());
    const bytes = async (start, len) => {
      if (start < from || start + len > from + buf.length) {
        from = start;
        buf = new Uint8Array(await blob.slice(start, start + Math.max(len, WINDOW)).arrayBuffer());
      }
      return buf.slice(start - from, start - from + len);
    };
    const head = await bytes(0, 8);
    if ([137, 80, 78, 71, 13, 10, 26, 10].some((b, i) => head[i] !== b)) return null;
    const out = { width: 0, height: 0, text: {} };
    let pos = 8, left = ComfyMeta.MAX_TEXT;
    while (pos + 8 <= blob.size) {
      const h = new DataView((await bytes(pos, 8)).buffer);
      const len = h.getUint32(0);
      const type = String.fromCharCode(h.getUint8(4), h.getUint8(5), h.getUint8(6), h.getUint8(7));
      if (type === 'IDAT' || type === 'IEND') break; // ComfyUI writes its text before the image data
      if (type === 'IHDR' || type === 'tEXt' || type === 'iTXt') {
        if (type === 'IHDR') {
          const v = new DataView((await bytes(pos + 8, 13)).buffer);
          out.width = v.getUint32(0);
          out.height = v.getUint32(4);
        } else if (len <= left) {
          const [key, value, size] = await ComfyMeta.readText(type, await bytes(pos + 8, len), left);
          left -= Math.max(len, size || 0);
          if (key) out.text[key] = value;
        }
      }
      pos += 12 + len;
    }
    return out;
  },

  // Returns [key, text, bytes used], or nothing for text the gallery does not need
  async readText(type, d, limit = ComfyMeta.MAX_TEXT) {
    const zero = d.indexOf(0);
    if (zero < 1) return [];
    const key = new TextDecoder('latin1').decode(d.subarray(0, zero));
    if (key !== 'prompt' && key !== 'workflow') return [];
    if (type === 'tEXt') return [key, new TextDecoder('latin1').decode(d.subarray(zero + 1)), d.length];
    const compressed = d[zero + 1] === 1;
    const langEnd = d.indexOf(0, zero + 3);
    const keyEnd = d.indexOf(0, langEnd + 1);
    let body = d.subarray(keyEnd + 1);
    if (compressed) {
      const reader = new Blob([body]).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
      const parts = [];
      let size = 0;
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        size += r.value.length;
        if (size > limit) { await reader.cancel().catch(() => {}); return ['', '', limit]; }
        parts.push(r.value);
      }
      body = new Uint8Array(await new Blob(parts).arrayBuffer());
    }
    return [key, new TextDecoder('utf-8').decode(body), body.length];
  },

  // ComfyUI can write NaN and Infinity, which is not valid JSON
  parse(json) {
    if (!json) return null;
    try { return JSON.parse(json); }
    catch {
      try { return JSON.parse(ComfyMeta.outsideStrings(json, /NaN|-?Infinity/, () => 'null')); }
      catch { return null; }
    }
  },

  // Replaces matches in JSON text but leaves everything inside quotes alone. An unterminated string also
  // counts as one match: otherwise a crafted file makes the search restart at every quote and freezes the page.
  outsideStrings(json, pattern, change) {
    return json.replace(new RegExp(/"[^"\\]*(?:\\[^][^"\\]*)*(?:"|\\?$)/.source + '|' + pattern.source, 'g'), m => m[0] === '"' ? m : change(m));
  },

  hasInputs: n => !!n && !!n.inputs && typeof n.inputs === 'object',

  // Follows the links from the sampler back to the text that actually drove the image.
  findPrompt(json, workflowJson) {
    const graph = ComfyMeta.parse(json);
    if (!graph || typeof graph !== 'object') return '';
    // ShowText stores the text that was really used in the workflow part, not the prompt part
    const shownText = new Map();
    if (json.includes('"ShowText')) {
      const saved = ComfyMeta.parse(workflowJson)?.nodes;
      for (const n of Array.isArray(saved) ? saved : []) {
        if (!/^ShowText/.test(n?.type)) continue;
        const text = [n.widgets_values].flat(3).filter(v => typeof v === 'string' && v.trim()).join('\n').trim();
        if (text) shownText.set(String(n.id), text);
      }
    }
    const nodes = Object.values(graph).filter(ComfyMeta.hasInputs);
    let steps = ComfyMeta.MAX_STEPS;
    const textKeys = ['text', 'string', 'prompt', 't5xxl', 'text_g', 'clip_l', 'text_l', 'text_positive', 'value'];

    const trace = (value, seen) => {
      if (typeof value === 'string') return value.trim();
      if (--steps < 0 || !Array.isArray(value) || typeof value[0] === 'object' || seen.has(String(value[0]))) return '';
      const node = graph[value[0]];
      if (!ComfyMeta.hasInputs(node)) return '';
      seen.add(String(value[0]));
      if (shownText.has(String(value[0]))) return shownText.get(String(value[0]));
      for (const k of textKeys) {
        const hit = k in node.inputs && trace(node.inputs[k], seen);
        if (hit) return hit;
      }
      for (const [k, v] of Object.entries(node.inputs)) {
        if (--steps < 0) return '';
        if (k === 'negative' || !Array.isArray(v)) continue;
        const hit = trace(v, seen);
        if (hit) return hit;
      }
      return '';
    };

    for (const n of nodes) {
      for (const k of ['positive', 'guider']) {
        const hit = Array.isArray(n.inputs[k]) && trace(n.inputs[k], new Set());
        if (hit) return hit;
      }
    }
    for (const n of nodes) {
      if (!/TextEncode/.test(n.class_type) || /negativ/i.test(n._meta?.title || '')) continue;
      const hit = trace(n.inputs.text ?? n.inputs.t5xxl, new Set());
      if (hit) return hit;
    }
    return '';
  },

  // Settings of the sampler that made the image, as [{ name, value }] with text values.
  // Settings that are not stored in the image are left out.
  findSettings(json) {
    // Seeds can be larger than JavaScript numbers hold exactly, so long integers are kept as text
    if (!json) return [];
    const graph = ComfyMeta.parse(ComfyMeta.outsideStrings(json, /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, m => /^\d{16,}$/.test(m) ? `"${m}"` : m));
    if (!graph || typeof graph !== 'object') return [];
    const isLink = v => Array.isArray(v) && v.length === 2 && typeof v[0] !== 'object' && ComfyMeta.hasInputs(graph[v[0]]);
    let steps = ComfyMeta.MAX_STEPS;
    const inputs = v => isLink(v) ? graph[v[0]].inputs : null;
    const nodes = Object.values(graph).filter(ComfyMeta.hasInputs);
    const sampler = nodes.find(n => isLink(n.inputs.positive) && ('steps' in n.inputs || 'sigmas' in n.inputs))?.inputs
      || nodes.find(n => isLink(n.inputs.guider))?.inputs;
    if (!sampler) return [];

    // A value, or the value behind a link to a number or seed node
    const read = (v, keys, depth = 0) => {
      if (typeof v === 'string') return v.trim();
      if (typeof v === 'number') return String(Number(v.toFixed(4)));
      const from = inputs(v);
      if (!from || depth > 8 || --steps < 0) return '';
      for (const k of [...keys, 'value', 'int', 'float', 'number']) {
        const hit = k in from && read(from[k], keys, depth + 1);
        if (hit) return hit;
      }
      return '';
    };
    const first = (keys, ...places) => {
      for (const p of places) for (const k of keys) {
        const hit = p && k in p && read(p[k], keys);
        if (hit) return hit;
      }
      return '';
    };
    // Nearest node behind a link that has one of the keys
    const behind = (link, keys) => {
      const queue = [link], seen = new Set();
      for (let at = 0; at < queue.length && --steps > 0; at++) {
        const v = queue[at], node = inputs(v);
        if (!node || seen.has(String(v[0]))) continue;
        seen.add(String(v[0]));
        if (keys.some(k => k in node)) return node;
        for (const next of Object.values(node)) if (isLink(next)) queue.push(next);
      }
      return null;
    };

    const guider = inputs(sampler.guider), sigmas = behind(sampler.sigmas, ['steps']);
    const positive = sampler.positive ?? guider?.positive ?? guider?.conditioning;

    // The model passes through LoRA and sampling nodes on its way to the sampler
    const loras = [], seen = new Set();
    let model = '', shift = '';
    for (let v = sampler.model ?? guider?.model; isLink(v) && !seen.has(String(v[0]));) {
      seen.add(String(v[0]));
      const n = inputs(v);
      if (typeof n.lora_name === 'string') loras.unshift(`${n.lora_name} (${read(n.strength_model, ['strength_model']) || '?'})`);
      loras.unshift(...Object.values(n).filter(l => l && l.on && l.lora).map(l => `${l.lora} (${read(l.strength, [])})`));
      shift ||= 'max_shift' in n ? [first(['max_shift'], n), first(['base_shift'], n)].filter(Boolean).join(' / ') : first(['shift'], n);
      model = first(['unet_name', 'ckpt_name', 'gguf_name'], n);
      if (model) break;
      v = isLink(n.model) ? n.model : Object.entries(n).find(([k, x]) => /model/i.test(k) && isLink(x))?.[1];
    }

    // Sorted, because the order of the files in the loader makes no difference
    const clip = behind(positive, ['clip_name', 'clip_name1', 'ckpt_name']);
    const decode = nodes.find(n => /VAEDecode/.test(n.class_type));
    const vae = behind(decode?.inputs.vae, ['vae_name', 'ckpt_name']);
    return [
      ['Model', model],
      ['LoRA', loras.join('\n')],
      ['Seed', first(['seed', 'noise_seed'], sampler, inputs(sampler.noise))],
      ['Steps', first(['steps'], sampler, sigmas)],
      ['CFG', first(['cfg'], sampler, guider)],
      ['Guidance', first(['guidance'], behind(positive, ['guidance']))],
      ['Sampler', first(['sampler_name'], sampler, inputs(sampler.sampler))],
      ['Scheduler', first(['scheduler'], sampler, sigmas)],
      ['Denoise', first(['denoise'], sampler, sigmas)],
      ['Shift', shift],
      ['Text encoder', clip ? ['clip_name', 'clip_name1', 'clip_name2', 'clip_name3', 'ckpt_name'].map(k => first([k], clip)).filter(Boolean).sort().join('\n') : ''],
      ['VAE', first(['vae_name', 'ckpt_name'], vae)]
    ].filter(([, value]) => value).map(([name, value]) => ({ name, value }));
  }
};
if (typeof module !== 'undefined') module.exports = ComfyMeta;
