/* The bridge to the open campaign tool
 * ------------------------------------------------------------
 * Designing needs the real editor (templates, fonts, photos, drawing), which only exists in the
 * browser. So for design tools this helper acts as a post office:
 *
 *   ChatGPT calls a design tool  →  the job waits here in a queue
 *   the open tool in the browser asks "anything for me?" (GET /bridge/<token>/next)
 *                                →  gets the job, runs it, posts the result (POST …/result)
 *   the result goes back to ChatGPT
 *
 * The browser keeps one question open for up to 25 seconds ("long polling"), so a job is picked
 * up almost at once. If no browser has asked for a while, the tool isn't open, and ChatGPT gets
 * a clear message instead of waiting forever.
 */
import crypto from 'node:crypto';

export class Bridge {
  constructor() {
    this.jobs = [];          // waiting for a browser
    this.waiting = new Map(); // job id -> { resolve, reject, timer }
    this.pollers = [];        // browsers waiting for a job
    this.lastSeen = 0;        // last time a browser asked
  }

  connected() { return this.pollers.length > 0 || Date.now() - this.lastSeen < 40000; }

  // Called by a tool: send a job to the browser and wait for the answer
  call(name, args, timeoutMs = 120000) {
    if (!this.connected()) {
      return Promise.reject(new Error('The campaign tool is not open on the computer that runs the helper (or the "ChatGPT connection" switch is off there). Ask the user to open the tool on that computer, then try again. Planning tools work without it.'));
    }
    return new Promise((resolve, reject) => {
      const job = { id: crypto.randomUUID(), name, args: args || {} };
      const timer = setTimeout(() => { this.waiting.delete(job.id); this.jobs = this.jobs.filter((j) => j !== job); reject(new Error('The campaign tool did not answer in time. It may be busy or closed.')); }, timeoutMs);
      this.waiting.set(job.id, { resolve, reject, timer });
      const p = this.pollers.shift();
      if (p) p(job); else this.jobs.push(job);
    });
  }

  // GET /bridge/<token>/next : hand out a job, or wait up to 25 s for one
  next(res) {
    this.lastSeen = Date.now();
    let timer = null;
    const send = (job) => {
      clearTimeout(timer);
      if (res.writableEnded) { if (job) this.jobs.unshift(job); return; }
      if (!job) { res.writeHead(204, cors()); return res.end(); }
      res.writeHead(200, Object.assign({ 'content-type': 'application/json' }, cors()));
      res.end(JSON.stringify(job));
    };
    const job = this.jobs.shift();
    if (job) return send(job);
    timer = setTimeout(() => { this.pollers = this.pollers.filter((p) => p !== send); this.lastSeen = Date.now(); send(null); }, 25000);
    this.pollers.push(send);
    res.on('close', () => { clearTimeout(timer); this.pollers = this.pollers.filter((p) => p !== send); this.lastSeen = Date.now(); });
  }

  // POST /bridge/<token>/result : the browser's answer
  result(body) {
    this.lastSeen = Date.now();
    const w = body && this.waiting.get(body.id); if (!w) return;
    clearTimeout(w.timer); this.waiting.delete(body.id);
    w.resolve(body.result);
  }
}

// The tool is opened as a file (or from another address), so the helper must say "other pages may
// read my answers" (CORS), and that it's fine to be reached from a page (Private Network Access).
export const cors = () => ({ 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type', 'access-control-allow-private-network': 'true', 'cache-control': 'no-store' });
