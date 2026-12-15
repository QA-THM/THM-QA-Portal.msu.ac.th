/* ============================================================
   gas-client.js — แทนที่ google.script.run ด้วย fetch() + Auto-Retry
   ใช้ร่วมกันทั้ง index.html และ admin.html
   ============================================================ */
(function () {
  // ▼▼▼ วาง Web App URL ที่ได้จากการ Deploy ตรงนี้ (ลงท้ายด้วย /exec) ▼▼▼
  const GAS_URL = 'https://script.google.com/a/macros/msu.ac.th/s/AKfycbxzwaXXcHvhy6gbTOdXQ1uG1g-7pXnnslDJmHZjUsP2WgijCU2rpFeBHe8kyWgWkF7e/exec';
  // ▲▲▲ ─────────────────────────────────────────────────────────── ▲▲▲

  const MAX_RETRY = 3;          // ส่งซ้ำสูงสุด 3 ครั้ง (นอกเหนือจากครั้งแรก)
  const DELAY_MIN = 1000;       // หน่วงสุ่ม 1–3 วินาที
  const DELAY_MAX = 3000;
  const KEY_STORE = 'fthm_admin_key';

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const randDelay = () => DELAY_MIN + Math.random() * (DELAY_MAX - DELAY_MIN);

  // ส่ง 1 ครั้ง — ใช้ text/plain เพื่อเลี่ยง CORS preflight (GAS ตอบ OPTIONS ไม่ได้)
  async function sendOnce(fn, args) {
    const res = await fetch(GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ fn, args, key: sessionStorage.getItem(KEY_STORE) || '' }),
      redirect: 'follow'
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json(); // ถ้า GAS ตอบหน้า error (HTML) จะ throw ที่นี่ → ถูก retry
  }

  async function call(fn, args) {
    let attempt = 0;
    for (;;) {
      let out = null, netErr = null;
      try { out = await sendOnce(fn, args); } catch (e) { netErr = e; }

      if (out && out.ok) return out.result;

      // ต้องการรหัสผู้ดูแล (เฉพาะคำสั่งบันทึก/อัปโหลด)
      if (out && out.code === 'unauthorized') {
        const k = window.prompt('กรุณากรอกรหัสผู้ดูแลระบบ (Admin Key)');
        if (!k) throw new Error('ยกเลิกการกรอกรหัสผู้ดูแล');
        sessionStorage.setItem(KEY_STORE, k);
        continue; // ลองใหม่ด้วยรหัสใหม่ (ไม่นับเป็น retry)
      }
      if (out && out.code === 'unauthorized_final') sessionStorage.removeItem(KEY_STORE);

      // retry เฉพาะ: เครือข่ายล้ม / เซิร์ฟเวอร์ตอบ busy (คิวเต็ม)
      const retryable = !!netErr || (out && out.retry === true);
      if (!retryable || attempt >= MAX_RETRY) {
        throw new Error((out && out.error) || (netErr && netErr.message) || 'unknown error');
      }
      attempt++;
      await sleep(randDelay());
    }
  }

  // ทำให้เรียกเหมือนเดิมได้: google.script.run.withSuccessHandler(..).withFailureHandler(..).fnName(args)
  function builder(ok, fail) {
    return new Proxy({}, {
      get(_, name) {
        if (name === 'withSuccessHandler') return f => builder(f, fail);
        if (name === 'withFailureHandler') return f => builder(ok, f);
        return (...args) => {
          call(String(name), args).then(
            r => { if (ok) ok(r); },
            e => { if (fail) fail(e); else console.error(name, e); }
          );
        };
      }
    });
  }

  window.google = { script: { run: builder(null, null) } };
  window.gasCall = call; // เผื่อเรียกแบบ async/await โดยตรง
})();
