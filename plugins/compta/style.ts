/** Feuille de style de GloubiCompta : tout est préfixé par .gc pour ne gêner personne. */
export const CSS = `
.gc { position:absolute; inset:76px 3vw 5vh; display:flex; flex-direction:column; background:#0c1a33; color:#e6eeff;
  font:13px/1.45 system-ui, sans-serif; border:3px solid #2b4a80; border-radius:10px; box-shadow:0 0 0 6px #111, 0 10px 40px #000a;
  outline:none; overflow:hidden; z-index:5; }
.gc[hidden], .gc [hidden] { display:none !important; }
.gc * { box-sizing:border-box; }
.gc header { display:flex; align-items:center; gap:12px; padding:8px 12px; background:linear-gradient(#21427a,#17305c); border-bottom:1px solid #2b4a80; }
.gc header .logo { font:bold 16px/1 monospace; color:#ffd34d; letter-spacing:1px; }
.gc header .soc { color:#b8c9ee; }
.gc header .sp { flex:1; }
.gc nav { display:flex; flex-wrap:wrap; gap:2px; padding:6px 8px 0; background:#10234a; border-bottom:1px solid #2b4a80; }
.gc nav button { border:1px solid #2b4a80; border-bottom:0; border-radius:6px 6px 0 0; background:#132a55; color:#b8c9ee; padding:5px 10px; cursor:pointer; }
.gc nav button.on { background:#0c1a33; color:#ffd34d; font-weight:600; }
.gc main { flex:1; overflow:auto; padding:12px 14px; }
.gc footer { display:flex; gap:12px; padding:4px 12px; background:#10234a; border-top:1px solid #2b4a80; color:#8ea3cf; font-size:12px; }
.gc footer .msg.ok { color:#7ee08a; } .gc footer .msg.ko { color:#ff8a8a; }
.gc h2 { margin:4px 0 10px; font-size:16px; color:#ffd34d; }
.gc h3 { margin:14px 0 6px; font-size:14px; color:#cfe0ff; }
.gc button { font:inherit; }
.gc .btn { background:#2b5bb0; color:#fff; border:1px solid #4a7ad0; border-radius:5px; padding:4px 10px; cursor:pointer; }
.gc .btn:hover { background:#3567c4; } .gc .btn:disabled { opacity:.45; cursor:default; }
.gc .btn.sec { background:#1a3264; border-color:#2b4a80; } .gc .btn.danger { background:#8a2330; border-color:#b33a49; }
.gc .btn.mini { padding:1px 6px; font-size:12px; }
.gc input, .gc select { font:inherit; background:#071226; color:#e6eeff; border:1px solid #2b4a80; border-radius:4px; padding:3px 6px; }
.gc input:focus, .gc select:focus { outline:2px solid #ffd34d55; border-color:#ffd34d; }
.gc label { display:inline-flex; flex-direction:column; gap:2px; font-size:11px; color:#8ea3cf; }
.gc .row { display:flex; flex-wrap:wrap; gap:10px; align-items:flex-end; margin-bottom:10px; }
.gc table { border-collapse:collapse; width:100%; font-size:12.5px; }
.gc th { position:sticky; top:-12px; background:#17305c; color:#cfe0ff; text-align:left; font-weight:600; padding:4px 6px; z-index:1; }
.gc td { padding:3px 6px; border-bottom:1px solid #1a2f57; vertical-align:top; }
.gc tr.sep td { border-top:1px solid #2b4a80; }
.gc tr.tot td { font-weight:700; background:#132a55; }
.gc tr.cls td { font-weight:600; color:#ffd34d; background:#0f2147; }
.gc tr.x td { opacity:.5; text-decoration:line-through; }
.gc .m { text-align:right; font-family:ui-monospace, monospace; white-space:nowrap; }
.gc .neg { color:#ff9a9a; }
.gc .c { font-family:ui-monospace, monospace; color:#9fd0ff; cursor:pointer; }
.gc .c:hover { text-decoration:underline; }
.gc .dim { color:#8ea3cf; }
.gc .badge { display:inline-block; padding:0 6px; border-radius:8px; background:#2b4a80; font-size:11px; }
.gc .badge.ok { background:#1f6b35; } .gc .badge.ko { background:#8a2330; }
.gc .tiles { display:grid; grid-template-columns:repeat(auto-fill,minmax(170px,1fr)); gap:10px; margin-bottom:14px; }
.gc .tile { background:#132a55; border:1px solid #2b4a80; border-radius:8px; padding:8px 10px; }
.gc .tile b { display:block; font:600 18px/1.3 ui-monospace, monospace; color:#fff; }
.gc .tile span { font-size:11px; color:#8ea3cf; }
.gc .cols { display:grid; grid-template-columns:1fr 1fr; gap:16px; }
.gc .bars { display:flex; align-items:flex-end; gap:6px; height:120px; padding:6px; background:#0a1630; border-radius:6px; }
.gc .bars div { flex:1; display:flex; align-items:flex-end; gap:1px; height:100%; position:relative; }
.gc .bars i { display:block; flex:1; min-height:1px; } .gc .bars i.p { background:#4fb36a; } .gc .bars i.ch { background:#c4505e; }
.gc .bars small { position:absolute; bottom:-16px; left:0; right:0; text-align:center; font-size:10px; color:#8ea3cf; }
.gc .lines td input { width:100%; }
.gc .lines td.cpt { width:150px; } .gc .lines td.mt { width:120px; } .gc .lines td.mt input { text-align:right; font-family:ui-monospace, monospace; }
.gc .ecart { font-weight:700; } .gc .ecart.ok { color:#7ee08a; } .gc .ecart.ko { color:#ff8a8a; }
.gc .box { border:1px solid #2b4a80; border-radius:8px; padding:10px; margin-bottom:12px; background:#0f2147; }
.gc-hint { position:absolute; left:50%; bottom:18%; transform:translateX(-50%); padding:6px 14px; border-radius:6px;
  background:#0c1a33e0; color:#ffd34d; font:600 14px system-ui, sans-serif; border:1px solid #2b4a80; pointer-events:none; }
.gc-hint[hidden] { display:none; }
@media (max-width:800px) { .gc .cols { grid-template-columns:1fr; } }
`;
