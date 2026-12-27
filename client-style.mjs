// DSH sets color-scheme on the root element. Keep every selector inside the plugin.
export const styles=String.raw`
.scrum-ui {
 --sc-bg:light-dark(#fff,#1c1d20);
 --sc-ink:light-dark(#151922,#f3f5f8);
 --sc-muted:light-dark(#5c6574,#acb4c0);
 --sc-blue:light-dark(#2459d7,#89afff);
 --sc-good:light-dark(#087452,#59dbad);
 --sc-warn:light-dark(#914600,#ffbd72);
 --sc-bad:light-dark(#bb3437,#ff9595);
 --sc-line:light-dark(#e4e7ed,#393c43);
 --sc-track:light-dark(#e4eaf4,#393f4d);
 --sc-surface:light-dark(#f4f6fa,#26282e);
 --sc-wash:color-mix(in srgb,var(--sc-blue) 8%,transparent);
 --sc-ease:cubic-bezier(.22,.8,.2,1);
 --sc-radius:12px;
 --sc-gap:20px;
 --sc-pad:22px;
 color:var(--sc-ink);
 font-family:inherit;
 font-size:15px;
 line-height:1.5;
 text-align:start;
 font-variant-numeric:tabular-nums;
 overflow-wrap:anywhere;
 -webkit-font-smoothing:antialiased;
}
.scrum-ui,.scrum-ui * {box-sizing:border-box;min-width:0}
.scrum-ui :is(h2,h3,p,dl,dd,dt) {margin:0;color:inherit;line-height:inherit;font-size:inherit}
.scrum-ui h2 {font-size:22px;font-weight:650;letter-spacing:-.035em;line-height:1.25}
.scrum-ui h3 {font-size:16px;font-weight:620;letter-spacing:-.015em;line-height:1.4}
.scrum-ui svg {display:block;flex:none}
.scrum-ui :is(button,select,summary) {
 color:inherit;font:inherit;line-height:1.3;cursor:pointer;
 border:0;border-radius:8px;background:transparent;
 transition:background-color .18s,color .18s,box-shadow .18s,transform .12s var(--sc-ease);
}
.scrum-ui :is(button,summary) {
 min-height:44px;display:inline-flex;align-items:center;justify-content:center;gap:7px;
 padding:8px 12px;font-weight:550;user-select:none;
}
.scrum-ui button:disabled,.scrum-ui select:disabled {cursor:default;opacity:.58}
.scrum-ui :is(button,select,summary,[tabindex]):focus-visible {outline:2px solid var(--sc-blue);outline-offset:2px}
.scrum-ui button:not(:disabled):active {transform:scale(.975)}
.scrum-ui [data-tone="good"] {--sc-tone:var(--sc-good)}
.scrum-ui [data-tone="warn"] {--sc-tone:var(--sc-warn)}
.scrum-ui [data-tone="bad"] {--sc-tone:var(--sc-bad)}
.scrum-ui [data-tone="blue"] {--sc-tone:var(--sc-blue)}
.scrum-ui [data-tone="muted"] {--sc-tone:var(--sc-muted)}
.scrum-ui .sc-dot {flex:none;display:inline-block;width:7px;height:7px;background:var(--sc-tone,currentColor);border-radius:50%}
.scrum-ui .sc-status,.scrum-ui .sc-phase {
 display:inline-flex;align-items:center;gap:6px;flex:none;
 border-radius:20px;padding:4px 9px;line-height:1.3;font-size:12px;font-weight:600;
 color:var(--sc-tone,var(--sc-muted));background:color-mix(in srgb,currentColor 8%,transparent);
}
.scrum-ui .sc-phase {font-size:13px;font-weight:500;background:none;padding:0}
.scrum-ui .sc-status {max-width:100%}
.scrum-ui .sc-alert,.scrum-ui .sc-reason {
 display:flex;align-items:flex-start;gap:9px;line-height:1.5;
 padding:11px 13px;color:var(--sc-bad);border-radius:10px;font-size:14px;
 background:color-mix(in srgb,currentColor 7%,var(--sc-bg));white-space:pre-wrap;
}
.scrum-ui .sc-alert {align-items:center}
.scrum-ui .sc-alert span {flex:1}
.scrum-ui .sc-alert button {font-size:13px;padding:4px;min-width:36px;min-height:36px}
.scrum-ui .sc-reason {color:var(--sc-warn)}
.scrum-ui .sc-reason svg {margin-top:2px}
.scrum-ui .sc-muted,.scrum-ui .sc-foot,.scrum-ui .sc-label {color:var(--sc-muted);font-size:13px;line-height:1.55}
.scrum-ui .sc-label {font-size:14px;font-weight:520}
.scrum-ui .sc-row {display:flex;align-items:center;gap:10px;justify-content:space-between;flex-wrap:wrap}
.scrum-ui .sc-row>h3 {flex:1 1 150px}
.scrum-ui .sc-total {font-weight:500;color:var(--sc-muted);margin-left:3px}
.scrum-ui.sc-header,.scrum-ui .sc-connection,.scrum-ui .sc-controls {display:flex;align-items:center;gap:6px}
.scrum-ui.sc-header {flex:none;position:relative;font-size:12px;line-height:1.2;white-space:nowrap}
.scrum-ui .sc-connection {padding-inline:3px 6px;font-weight:500}
.scrum-ui .sc-connection-icon {display:grid;place-items:center;border-radius:50%;width:16px;height:16px;color:var(--sc-tone);background:color-mix(in srgb,currentColor 12%,transparent)}
.scrum-ui .sc-connection-icon svg {stroke-width:3}
.scrum-ui.sc-header button {font-size:12px;gap:5px;padding:5px 9px;min-height:30px;border:1px solid var(--sc-line)}
.scrum-ui.sc-header .sc-open {color:var(--sc-blue);border-color:transparent;background:var(--sc-wash)}
.scrum-ui .sc-hdt svg {fill:currentColor}
.scrum-ui .sc-switch {width:24px;height:14px;border-radius:20px;display:flex;padding:2px;background:var(--sc-muted);transition:background .2s}
.scrum-ui .sc-switch:after {content:'';width:10px;height:10px;background:var(--sc-bg);border-radius:50%;transition:transform .26s var(--sc-ease)}
.scrum-ui .sc-hdt[data-on="true"] .sc-switch {background:var(--sc-blue)}
.scrum-ui .sc-hdt[data-on="true"] .sc-switch:after {transform:translateX(10px)}
.scrum-ui .sc-hdt[data-on="true"] {color:var(--sc-blue);border-color:color-mix(in srgb,currentColor 24%,transparent)}
.scrum-ui .sc-hdt[data-on="false"] {color:var(--sc-muted)}
.scrum-ui .sc-brief {display:none}
.scrum-ui .sc-count {font-size:12px;font-weight:650}
.scrum-ui.sc-header .sc-alert {position:absolute;z-index:3;top:calc(100% + 6px);right:0;width:min(320px,80vw);white-space:normal;box-shadow:0 5px 20px #0002}
@media(max-width:1680px){
 .scrum-ui .sc-connection .sc-full {display:none}
 .scrum-ui .sc-brief {display:inline}
}
@media(max-width:1320px){
 .scrum-ui .sc-open .sc-full,.scrum-ui .sc-brief {display:none}
 .scrum-ui.sc-header button {padding-inline:6px}
 .scrum-ui.sc-header,.scrum-ui .sc-controls {gap:4px}
}
@media(max-width:470px){
 .scrum-ui.sc-header .sc-connection {padding:0}
 .scrum-ui.sc-header .sc-count,.scrum-ui.sc-header .sc-hdt svg,.scrum-ui.sc-header .sc-switch {display:none}
 .scrum-ui.sc-header button {padding-inline:5px}
 .scrum-ui.sc-header .sc-open {min-width:30px}
}
@media(max-width:355px){
 .scrum-ui.sc-header {gap:3px}
 .scrum-ui.sc-header .sc-hdt {font-size:11px;padding-inline:4px}
}
.scrum-ui.sc-monitor {
 container:scrum / inline-size;display:flex;flex-direction:column;
 width:100%;height:100%;min-height:0;overflow:hidden;background:var(--sc-bg);
}
.scrum-ui .sc-tabs {
 position:relative;display:grid;grid-template-columns:repeat(3,minmax(0,1fr));flex:none;
 margin-inline:var(--sc-pad);border-bottom:1px solid var(--sc-line);padding:6px 0;
}
.scrum-ui .sc-tabs:after {
 content:'';position:absolute;bottom:-1px;left:0;height:2px;width:calc(100% / 3);
 transform:translateX(calc(100% * var(--tab)));background:var(--sc-blue);
 transition:transform .38s var(--sc-ease);border-radius:4px;
}
.scrum-ui .sc-tabs button {padding:6px 2px;color:var(--sc-muted);font-size:14px;gap:6px;white-space:nowrap}
.scrum-ui .sc-tabs button[aria-selected="true"] {color:var(--sc-blue);font-weight:650}
.scrum-ui .sc-tabs .sc-dot {width:6px;height:6px}
.scrum-ui .sc-scroll {overflow:auto;overscroll-behavior:contain;flex:1;min-height:0;scroll-padding-block:16px}
.scrum-ui .sc-scroll:focus-visible {outline-offset:-3px}
.scrum-ui .sc-body,.scrum-ui.sc-settings {display:flex;flex-direction:column;gap:var(--sc-gap)}
.scrum-ui .sc-body {padding:24px var(--sc-pad) 36px;margin-inline:auto;max-width:840px;animation:sc-reveal .38s var(--sc-ease)}
.scrum-ui .sc-goal {display:flex;gap:10px;align-items:flex-start}
.scrum-ui .sc-goal svg {color:var(--sc-blue);margin-top:2px}
.scrum-ui .sc-goal p {margin-top:3px;white-space:pre-wrap}
.scrum-ui .sc-link {
 display:flex;width:100%;justify-content:space-between;text-align:left;
 background:var(--sc-surface);padding:13px 14px;min-height:48px;border-radius:var(--sc-radius);font-size:14px;
}
.scrum-ui .sc-link>svg {color:var(--sc-muted);transition:transform .24s var(--sc-ease)}
.scrum-ui :is(.sc-local,.sc-route-mode,.sc-backend) {display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-weight:600}
.scrum-ui :is(.sc-local,.sc-route-mode,.sc-backend)>svg {color:var(--sc-blue)}
.scrum-ui .sc-local .sc-muted,.scrum-ui .sc-backend .sc-muted {font-weight:450}
.scrum-ui .sc-number {font-size:13px;font-weight:600;background:var(--sc-wash);color:var(--sc-blue);border-radius:6px;padding:2px 7px}
.scrum-ui .sc-filters {display:flex;flex-wrap:wrap;gap:4px}
.scrum-ui .sc-filters button {min-height:36px;font-size:13px;color:var(--sc-muted);padding:7px 10px}
.scrum-ui .sc-filters [aria-pressed="true"] {background:var(--sc-wash);color:var(--sc-blue)}
.scrum-ui .sc-worker {display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
.scrum-ui .sc-worker+.sc-worker {border-top:1px solid var(--sc-line);padding-top:22px}
.scrum-ui .sc-byline {display:flex;gap:5px 9px;color:var(--sc-muted);align-items:baseline;flex-wrap:wrap;font-size:13px;margin-top:-5px}
.scrum-ui .sc-byline span:first-child {font-weight:550;color:var(--sc-ink)}
.scrum-ui .sc-evidence {display:flex;align-items:baseline;justify-content:space-between;gap:8px;font-size:13px;color:var(--sc-muted);white-space:pre-wrap}
.scrum-ui .sc-evidence span:last-child {color:var(--sc-ink)}
.scrum-ui .sc-details {border-top:1px solid var(--sc-line)}
.scrum-ui summary {display:flex;list-style:none;justify-content:flex-start;font-size:14px;font-weight:550;padding:9px 0;color:var(--sc-blue)}
.scrum-ui summary::-webkit-details-marker {display:none}
.scrum-ui summary svg:last-child,.scrum-ui .sc-assignment>svg:last-child {margin-left:auto;transition:transform .25s var(--sc-ease)}
.scrum-ui details[open] summary svg:last-child,.scrum-ui .sc-assignment[aria-expanded="true"]>svg:last-child {transform:rotate(90deg)}
.scrum-ui .sc-details dl {animation:sc-reveal .26s var(--sc-ease);font-size:14px}
.scrum-ui .sc-details dt {font-size:13px;font-weight:600;color:var(--sc-muted);margin-block:10px 4px}
.scrum-ui .sc-details dd {white-space:pre-wrap}
.scrum-ui .sc-details code {display:block;font-size:13px;overflow-wrap:anywhere;line-height:1.65}
.scrum-ui .sc-empty {display:grid;justify-items:center;gap:10px;text-align:center;padding:34px 10px}
.scrum-ui .sc-empty svg {color:var(--sc-muted);margin-bottom:4px}
.scrum-ui .sc-empty p {max-width:32ch;font-size:14px;color:var(--sc-muted)}
.scrum-ui .sc-provider {display:grid;gap:5px;margin-top:-5px}
.scrum-ui .sc-cache {display:flex;align-items:center;gap:20px;padding-block:6px}
.scrum-ui .sc-gauge {width:clamp(92px,30cqi,135px);height:auto;color:var(--sc-blue)}
.scrum-ui .sc-gauge circle:nth-child(2) {transition:stroke-dashoffset .48s var(--sc-ease)}
.scrum-ui .sc-big {font-weight:630;font-size:clamp(36px,10cqi,48px);letter-spacing:-.055em;line-height:1.2;margin-block:3px}
.scrum-ui .sc-big small {font-size:.56em;margin-left:4px;letter-spacing:-.03em;color:var(--sc-muted)}
.scrum-ui .sc-meters {display:grid;grid-template-columns:1fr 1.2fr 1fr;gap:16px;padding:18px 0;border-block:1px solid var(--sc-line)}
.scrum-ui .sc-meters dt,.scrum-ui .sc-meters span {color:var(--sc-muted);font-size:13px;line-height:1.4}
.scrum-ui .sc-meters dd {font-size:24px;font-weight:610;letter-spacing:-.04em;margin:3px 0;line-height:1.3}
.scrum-ui .sc-meters small {font-size:15px;font-weight:500;color:var(--sc-muted);letter-spacing:0}
.scrum-ui .sc-track {height:6px;border-radius:8px;background:var(--sc-track);overflow:hidden;margin-top:10px}
.scrum-ui .sc-track span {display:block;transform-origin:left;height:100%;background:var(--sc-blue);transition:transform .26s var(--sc-ease)}
.scrum-ui .sc-foot {margin-top:-10px}
.scrum-ui .sc-tools {display:grid;gap:10px}
.scrum-ui .sc-segment {
 position:relative;isolation:isolate;display:grid;grid-template-columns:1fr 1fr;
 padding:4px;background:var(--sc-surface);border-radius:var(--sc-radius);
}
.scrum-ui .sc-segment:before {
 content:'';position:absolute;z-index:-1;inset:4px auto 4px 4px;width:calc(50% - 4px);
 border-radius:9px;background:var(--sc-bg);box-shadow:0 1px 3px #0a20421a,0 0 0 1px var(--sc-line);
 transition:transform .38s var(--sc-ease);
}
.scrum-ui .sc-segment[data-mode="expanded"]:before {transform:translateX(100%)}
.scrum-ui .sc-segment button {flex-direction:column;gap:3px;min-height:60px;padding:8px 4px}
.scrum-ui .sc-segment button[aria-pressed="true"] {color:var(--sc-blue);font-weight:630}
.scrum-ui .sc-segment button span {font-size:13px;color:var(--sc-muted);font-weight:450}
.scrum-ui.sc-standalone {container:scrum / inline-size;max-width:800px;padding:4px 4px 28px;width:100%}
.scrum-ui .sc-routing {border-top:1px solid var(--sc-line)}
.scrum-ui .sc-assignment {display:grid;width:100%;grid-template-columns:minmax(76px,25%) 28px minmax(0,1fr) 16px;
 gap:10px;min-height:68px;padding:12px 4px;text-align:start;font-size:14px;line-height:1.4}
.scrum-ui .sc-role {border-bottom:1px solid var(--sc-line)}
.scrum-ui .sc-wire {width:100%;color:var(--sc-track);transition:color .2s}
.scrum-ui .sc-assignment>svg:last-child {color:var(--sc-muted)}
.scrum-ui .sc-assignment[aria-expanded="true"] .sc-wire,
.scrum-ui .sc-assignment[aria-expanded="true"] .sc-role-name {color:var(--sc-blue)}
.scrum-ui .sc-assignment[aria-expanded="true"] .sc-wire path {animation:sc-connect .4s var(--sc-ease)}
.scrum-ui .sc-model {font-weight:560}
.scrum-ui .sc-model span {display:block;font-size:13px;font-weight:430;margin-top:3px;color:var(--sc-muted)}
.scrum-ui .sc-edit {display:grid;grid-template-columns:minmax(0,1fr) minmax(100px,30%);gap:8px 12px;padding:5px 3px 14px;animation:sc-reveal .28s var(--sc-ease)}
.scrum-ui .sc-edit label {font-size:13px;color:var(--sc-muted);font-weight:500}
.scrum-ui .sc-edit select {
 display:block;margin-top:5px;width:100%;min-height:44px;appearance:auto;
 border:1px solid var(--sc-line);padding:8px;font-size:14px;color:var(--sc-ink);
 background:var(--sc-bg);text-overflow:ellipsis;
}
.scrum-ui .sc-edit .sc-row {grid-column:1/-1;font-size:14px}
.scrum-ui .sc-edit button {color:var(--sc-blue)}
.scrum-ui .sc-saved {display:flex;gap:5px;align-items:center;color:var(--sc-good);font-size:13px}
.scrum-ui .sc-saved:not(:empty) {min-height:32px;animation:sc-reveal .24s var(--sc-ease)}
@container scrum (max-width:430px) {
 .scrum-ui .sc-body,.scrum-ui .sc-tabs {--sc-pad:18px}
 .scrum-ui .sc-meters {display:grid;grid-template-columns:1fr;gap:14px}
 .scrum-ui .sc-meters>div {display:flex;align-items:center;flex-wrap:wrap;gap:3px 10px}
 .scrum-ui .sc-meters dt {flex:1;font-size:14px}
 .scrum-ui .sc-meters dd {font-size:21px;margin:0}
 .scrum-ui .sc-meters span {font-size:12px}
 .scrum-ui .sc-meters .sc-track {flex-basis:100%;margin-top:5px;height:4px}
 .scrum-ui .sc-assignment {grid-template-columns:minmax(78px,27%) 18px minmax(0,1fr) 16px;gap:7px}
 .scrum-ui .sc-edit {grid-template-columns:1fr}
 .scrum-ui .sc-cache {gap:14px}
 .scrum-ui .sc-tabs button {font-size:13px;gap:4px}
 .scrum-ui .sc-tabs button svg {width:16px}
}
@container scrum (max-width:330px) {
 .scrum-ui .sc-body,.scrum-ui .sc-tabs {--sc-pad:12px}
 .scrum-ui .sc-tabs button svg,.scrum-ui .sc-wire {display:none}
 .scrum-ui .sc-assignment {grid-template-columns:29% minmax(0,1fr) 16px}
 .scrum-ui .sc-meters>div>span {flex-basis:100%}
 .scrum-ui .sc-gauge {width:76px}
 .scrum-ui .sc-segment button {font-size:14px}
}
@media (hover:hover) {
 .scrum-ui :is(button,summary):not(:disabled):hover {background-color:var(--sc-wash)}
 .scrum-ui .sc-link:hover>svg {transform:translateX(2px)}
 .scrum-ui .sc-assignment:hover .sc-wire {color:var(--sc-blue)}
 .scrum-ui .sc-hdt[data-on="true"]:hover {color:var(--sc-bad);background-color:color-mix(in srgb,var(--sc-bad) 8%,transparent)}
 .scrum-ui .sc-hdt[data-on="true"]:hover .sc-switch {background:var(--sc-bad)}
}
@media (pointer:coarse) {
 .scrum-ui .sc-filters button,.scrum-ui .sc-alert button {min-height:44px;min-width:44px}
 .scrum-ui.sc-header button {min-height:40px;min-width:40px}
}
@keyframes sc-reveal {from{opacity:.6;transform:translateY(4px)}to{opacity:1;transform:translateY(0)}}
@keyframes sc-connect {from{stroke-dasharray:28;stroke-dashoffset:28}to{stroke-dasharray:28;stroke-dashoffset:0}}
@media (prefers-reduced-motion:reduce) {
 .scrum-ui *,.scrum-ui *:before,.scrum-ui *:after {animation:none!important;transition:none!important}
 .scrum-ui button:not(:disabled):active,.scrum-ui .sc-link:hover>svg {transform:none}
}
@media (forced-colors:active) {
 .scrum-ui [aria-pressed="true"],.scrum-ui [aria-selected="true"] {outline:2px solid Highlight;outline-offset:-4px}
 .scrum-ui .sc-gauge circle:nth-child(2) {stroke:Highlight}
}
`;
