import type { AuditReport } from '../types.js';

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function scoreColor(score: number): string {
  if (score >= 90) return '#10b981';
  if (score >= 80) return '#22c55e';
  if (score >= 70) return '#f59e0b';
  if (score >= 55) return '#f97316';
  return '#ef4444';
}

export function renderHtmlReport(report: AuditReport): string {
  const accent = scoreColor(report.score);
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (report.score / 100) * circumference;

  const pagesHtml = report.pages
    .map((page) => {
      const pixelsHtml =
        page.detectedPixels.length > 0
          ? page.detectedPixels
              .map(
                (p) =>
                  `<span class="pill${p.isPlaceholder || p.duplicateCount > 1 ? ' pill-warn' : ''}">${escapeHtml(p.platform)}: <strong>${escapeHtml(p.id)}</strong>${p.duplicateCount > 1 ? ` (${p.duplicateCount}x)` : ''}${p.isPlaceholder ? ' [placeholder]' : ''}</span>`
              )
              .join('')
          : '<span class="muted">No tracking pixels detected</span>';

      const catsHtml = page.categories
        .map((c) => {
          const cColor = scoreColor(c.score);
          return `<div class="cat-card">
            <div class="cat-head"><span>${escapeHtml(c.label)}</span><strong style="color:${cColor}">${c.score}/100</strong></div>
            <div class="bar"><div class="bar-fill" style="width:${c.score}%;background:${cColor}"></div></div>
            <div class="cat-counts">${c.counts.error} err · ${c.counts.warn} warn · ${c.counts.info} info</div>
          </div>`;
        })
        .join('');

      const rowsHtml = page.findings
        .map((f) => {
          const loc = f.file ? `${f.file}${f.line ? `:${f.line}` : ''}` : '-';
          return `<tr class="finding-row" data-sev="${escapeHtml(f.severity)}" data-cat="${escapeHtml(f.category)}">
            <td><span class="sev sev-${escapeHtml(f.severity)}">${escapeHtml(f.severity.toUpperCase())}</span></td>
            <td><code>${escapeHtml(f.ruleId)}</code><br><small class="muted">${escapeHtml(loc)}</small></td>
            <td><strong>${escapeHtml(f.title)}</strong><div class="msg">${escapeHtml(f.message)}</div>${f.evidence ? `<div class="ev"><code>${escapeHtml(f.evidence)}</code></div>` : ''}</td>
            <td class="fix">${escapeHtml(f.fix)}</td>
          </tr>`;
        })
        .join('');

      return `<section class="page-section">
        <div class="section-head">
          <h2>${escapeHtml(page.file)}</h2>
          <span class="badge">${page.score}/100 (${escapeHtml(page.grade)})</span>
        </div>
        <div class="pixels-box"><h3>Detected Pixels</h3><div class="pills">${pixelsHtml}</div></div>
        <div class="cats-grid">${catsHtml}</div>
        <div class="filters">
          <button class="f-btn active" data-filter="all">All (${page.findings.length})</button>
          <button class="f-btn" data-filter="error">Errors</button>
          <button class="f-btn" data-filter="warn">Warnings</button>
          <button class="f-btn" data-filter="info">Info</button>
          <button class="f-btn" data-filter="pass">Pass</button>
        </div>
        <table>
          <thead><tr><th>Severity</th><th>Rule / Location</th><th>Finding</th><th>Fix</th></tr></thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </section>`;
    })
    .join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>pixelcheck Report — ${escapeHtml(report.target)}</title>
  <style>
    :root { --bg:#0b0f17; --card:#121826; --border:#1f2937; --text:#e5e7eb; --muted:#9ca3af; }
    * { box-sizing:border-box; }
    body { margin:0; font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif; background:var(--bg); color:var(--text); line-height:1.5; padding:24px; }
    .wrap { max-width:1120px; margin:0 auto; }
    .hero { display:flex; gap:24px; align-items:center; background:var(--card); border:1px solid var(--border); border-radius:14px; padding:24px; margin-bottom:20px; flex-wrap:wrap; }
    .gauge { position:relative; width:128px; height:128px; flex:0 0 128px; }
    .gauge svg { transform:rotate(-90deg); }
    .gauge-val { position:absolute; inset:0; display:flex; flex-direction:column; align-items:center; justify-content:center; font-weight:700; }
    .gauge-val span { font-size:28px; line-height:1; }
    .gauge-val small { color:var(--muted); font-size:12px; }
    h1 { margin:0 0 6px; font-size:22px; }
    .meta { color:var(--muted); font-size:13px; word-break:break-all; }
    .stats { display:flex; gap:12px; margin-top:12px; flex-wrap:wrap; }
    .stat { background:#0f172a; border:1px solid var(--border); border-radius:8px; padding:6px 12px; font-size:13px; }
    .page-section { background:var(--card); border:1px solid var(--border); border-radius:14px; padding:20px; margin-bottom:20px; }
    .section-head { display:flex; justify-content:space-between; align-items:center; margin-bottom:12px; }
    .section-head h2 { margin:0; font-size:18px; word-break:break-all; }
    .badge { background:#1e293b; padding:4px 10px; border-radius:999px; font-size:13px; font-weight:600; }
    .pixels-box h3 { margin:0 0 8px; font-size:14px; color:var(--muted); }
    .pills { display:flex; gap:8px; flex-wrap:wrap; margin-bottom:16px; }
    .pill { background:#0f172a; border:1px solid #334155; padding:4px 10px; border-radius:999px; font-size:12px; }
    .pill-warn { border-color:#f59e0b; color:#fde68a; }
    .cats-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(190px,1fr)); gap:12px; margin-bottom:18px; }
    .cat-card { background:#0f172a; border:1px solid var(--border); border-radius:10px; padding:12px; }
    .cat-head { display:flex; justify-content:space-between; font-size:13px; margin-bottom:8px; }
    .bar { height:6px; background:#1e293b; border-radius:999px; overflow:hidden; margin-bottom:6px; }
    .bar-fill { height:100%; }
    .cat-counts, .muted { color:var(--muted); font-size:12px; }
    .filters { display:flex; gap:8px; margin-bottom:12px; flex-wrap:wrap; }
    .f-btn { background:#0f172a; color:var(--text); border:1px solid var(--border); border-radius:8px; padding:6px 12px; cursor:pointer; font-size:12px; }
    .f-btn.active { border-color:#38bdf8; color:#38bdf8; }
    table { width:100%; border-collapse:collapse; font-size:13px; }
    th, td { text-align:left; padding:10px 8px; border-top:1px solid var(--border); vertical-align:top; }
    th { color:var(--muted); font-weight:600; }
    .sev { display:inline-block; padding:2px 8px; border-radius:6px; font-size:11px; font-weight:700; }
    .sev-error { background:#450a0a; color:#fca5a5; }
    .sev-warn { background:#451a03; color:#fcd34d; }
    .sev-info { background:#082f49; color:#7dd3fc; }
    .sev-pass { background:#052e16; color:#86efac; }
    .msg { color:#cbd5e1; margin-top:4px; }
    .ev { margin-top:4px; }
    code { font-family:ui-monospace,SFMono-Regular,Consolas,monospace; font-size:12px; color:#93c5fd; word-break:break-all; }
    .fix { color:#a7f3d0; }
    .hidden { display:none; }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <div class="gauge">
        <svg width="128" height="128">
          <circle cx="64" cy="64" r="${radius}" stroke="#1f2937" stroke-width="10" fill="none"></circle>
          <circle cx="64" cy="64" r="${radius}" stroke="${accent}" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="${circumference.toFixed(2)}" stroke-dashoffset="${offset.toFixed(2)}"></circle>
        </svg>
        <div class="gauge-val"><span style="color:${accent}">${report.score}</span><small>Grade ${escapeHtml(report.grade)}</small></div>
      </div>
      <div>
        <h1>pixelcheck v${escapeHtml(report.version)}</h1>
        <div class="meta">Target: <code>${escapeHtml(report.target)}</code> · ${escapeHtml(report.sourceType)} · ${report.durationMs}ms</div>
        <div class="stats">
          <div class="stat">Errors: <strong>${report.summary.error}</strong></div>
          <div class="stat">Warnings: <strong>${report.summary.warn}</strong></div>
          <div class="stat">Info: <strong>${report.summary.info}</strong></div>
          <div class="stat">Pass: <strong>${report.summary.pass}</strong></div>
        </div>
      </div>
    </header>
    ${pagesHtml}
  </div>
  <script>
    document.querySelectorAll('.page-section').forEach(function (sec) {
      var btns = sec.querySelectorAll('.f-btn');
      var rows = sec.querySelectorAll('.finding-row');
      btns.forEach(function (btn) {
        btn.addEventListener('click', function () {
          btns.forEach(function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          var f = btn.getAttribute('data-filter');
          rows.forEach(function (r) {
            r.classList.toggle('hidden', f !== 'all' && r.getAttribute('data-sev') !== f);
          });
        });
      });
    });
  </script>
</body>
</html>`;
}
