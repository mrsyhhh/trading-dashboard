(() => {
  const DATA_PATH = "data/dashboard.json";
  const REFRESH_MS = 60000;
  const TZ = "Asia/Taipei";

  const state = {
    tab: "bot",
    data: null,
    expanded: new Set(),
    filters: { status: "all", direction: "all", session: "all" },
    charts: { equity: null, cumR: null },
    timer: null,
    loading: false,
  };

  const $ = (id) => document.getElementById(id);

  function isNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function pick(obj, keys, fallback = null) {
    if (!obj || typeof obj !== "object") return fallback;
    for (const key of keys) {
      if (obj[key] !== undefined && obj[key] !== null && obj[key] !== "") return obj[key];
    }
    return fallback;
  }

  function asArray(v) {
    return Array.isArray(v) ? v : [];
  }

  function dash(v) {
    return v === null || v === undefined || v === "" ? "—" : String(v);
  }

  function fmtNum(v, digits = 2) {
    if (!isNum(v)) return "—";
    return v.toLocaleString("en-US", {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    });
  }

  function fmtPrice(v) {
    if (!isNum(v)) return "—";
    const abs = Math.abs(v);
    const digits = abs >= 1000 ? 2 : abs >= 100 ? 2 : abs >= 1 ? 4 : 6;
    return v.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: digits,
    });
  }

  function fmtR(v, digits = 2) {
    if (!isNum(v)) return "—";
    const sign = v > 0 ? "+" : "";
    return sign + v.toFixed(digits) + "R";
  }

  function fmtPct(v, digits = 2) {
    if (!isNum(v)) return "—";
    const sign = v > 0 ? "+" : "";
    return sign + v.toFixed(digits) + "%";
  }

  function fmtRate(v) {
    if (!isNum(v)) return "—";
    return v.toFixed(1) + "%";
  }

  function fmtPf(v) {
    if (v === null || v === undefined) return "—";
    if (!isNum(v)) return "—";
    return v.toFixed(2);
  }

  function fmtUsd(v) {
    if (!isNum(v)) return "—";
    const sign = v > 0 ? "+" : v < 0 ? "-" : "";
    return sign + "$" + Math.abs(v).toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function toneClass(v) {
    if (!isNum(v) || v === 0) return "neu";
    return v > 0 ? "pos" : "neg";
  }

  function parseTime(value) {
    if (!value) return null;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function fmtTime(value) {
    if (!value) return "—";
    const d = parseTime(value);
    if (!d) {
      return String(value) + " UTC+8";
    }
    const parts = new Intl.DateTimeFormat("zh-TW", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(d);
    const get = (type) => (parts.find((p) => p.type === type) || {}).value || "";
    const hasClock = /T|\d{2}:\d{2}/.test(String(value));
    const date = `${get("year")}-${get("month")}-${get("day")}`;
    return hasClock ? `${date} ${get("hour")}:${get("minute")} UTC+8` : `${date} UTC+8`;
  }

  function timeValue(value) {
    const d = parseTime(value);
    return d ? d.getTime() : 0;
  }

  function sideKey(v) {
    const s = String(v || "").toLowerCase();
    if (s === "long" || s === "buy" || s === "多") return "long";
    if (s === "short" || s === "sell" || s === "空") return "short";
    return s || "unknown";
  }

  function sideLabel(v) {
    const s = sideKey(v);
    if (s === "long") return "多";
    if (s === "short") return "空";
    return dash(v);
  }

  function trendKey(v) {
    const s = String(v || "").toLowerCase();
    if (["bullish", "up", "long", "多", "多頭"].includes(s)) return "bullish";
    if (["bearish", "down", "short", "空", "空頭"].includes(s)) return "bearish";
    if (["neutral", "range", "flat", "盤整"].includes(s)) return "neutral";
    return s ? "unknown" : "unknown";
  }

  function trendLabel(v) {
    const k = trendKey(v);
    if (k === "bullish") return "多頭";
    if (k === "bearish") return "空頭";
    if (k === "neutral") return "盤整";
    return dash(v);
  }

  function sessionLabel(v) {
    if (!v) return "—";
    const map = {
      London: "LDN",
      LDN: "LDN",
      NY: "NY",
      NYPM: "NYPM",
      Asia: "Asia",
      "Weekend/Overnight": "Weekend",
      Unknown: "Unknown",
    };
    return map[v] || String(v);
  }

  function outcomeTone(trade) {
    const r = trade && trade.result_r;
    if (isNum(r)) {
      if (r > 0) return "pos";
      if (r < 0) return "neg";
      return "be";
    }
    const o = String((trade && trade.outcome) || "").toLowerCase();
    if (o.includes("win")) return "pos";
    if (o.includes("loss")) return "neg";
    if (o.includes("break") || o === "be") return "be";
    return "neu";
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function setBanner(text, isError) {
    const el = $("banner");
    if (!text) {
      el.className = "banner hidden";
      el.textContent = "";
      return;
    }
    el.className = "banner" + (isError ? " error" : "");
    el.textContent = text;
  }

  function kpi(label, valueHtml, sub) {
    return `<article class="card kpi"><div class="label">${label}</div><div class="value">${valueHtml}</div>${
      sub ? `<div class="sub">${sub}</div>` : ""
    }</article>`;
  }

  function empty(text) {
    return `<div class="empty">${escapeHtml(text)}</div>`;
  }

  function destroyChart(key) {
    if (state.charts[key]) {
      state.charts[key].destroy();
      state.charts[key] = null;
    }
  }

  function chartReady() {
    return typeof window.Chart === "function";
  }

  function renderEquityChart(canvasId, points) {
    destroyChart("equity");
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (!chartReady()) {
      canvas.replaceWith(Object.assign(document.createElement("div"), {
        className: "chart-fallback",
        textContent: "圖表函式庫載入失敗",
      }));
      return;
    }
    const labels = points.map((p) => fmtTime(p.time).replace(" UTC+8", ""));
    const values = points.map((p) => p.equity);
    const last = values[values.length - 1];
    const first = values[0];
    const color = isNum(last) && isNum(first) && last < first ? "#ff5d6c" : "#2ee59d";
    state.charts.equity = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [{
          data: values,
          borderColor: color,
          backgroundColor: color + "22",
          fill: true,
          tension: 0.25,
          pointRadius: values.length > 24 ? 0 : 3,
          borderWidth: 2,
        }],
      },
      options: chartOptions("權益"),
    });
  }

  function renderCumRChart(canvasId, points) {
    destroyChart("cumR");
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (!chartReady()) {
      canvas.replaceWith(Object.assign(document.createElement("div"), {
        className: "chart-fallback",
        textContent: "圖表函式庫載入失敗",
      }));
      return;
    }
    const labels = points.map((p, i) => p.symbol || (i === 0 ? "起點" : "#" + i));
    const values = points.map((p) => p.cumulative_r);
    const last = values[values.length - 1];
    const color = isNum(last) && last < 0 ? "#ff5d6c" : "#2ee59d";
    state.charts.cumR = new Chart(canvas, {
      type: "line",
      data: {
        labels,
        datasets: [{
          data: values,
          borderColor: color,
          backgroundColor: color + "22",
          fill: true,
          tension: 0.2,
          pointRadius: 3,
          borderWidth: 2,
        }],
      },
      options: chartOptions("累計 R"),
    });
  }

  function chartOptions(yTitle) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: "#11161e",
          borderColor: "#232b38",
          borderWidth: 1,
          titleColor: "#e8edf4",
          bodyColor: "#e8edf4",
        },
      },
      scales: {
        x: {
          ticks: { color: "#8b97a8", maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
          grid: { color: "rgba(35,43,56,0.7)" },
        },
        y: {
          title: { display: false, text: yTitle, color: "#8b97a8" },
          ticks: { color: "#8b97a8" },
          grid: { color: "rgba(35,43,56,0.7)" },
        },
      },
    };
  }

  function weeklyProgress(bot) {
    const weekly = bot.weekly_r;
    const limit = bot.weekly_limit_r;
    if (!isNum(weekly) || !isNum(limit) || limit === 0) {
      return { pct: 0, ok: true, text: "本週限額資料不足" };
    }
    if (limit < 0) {
      const used = weekly < 0 ? Math.min(1, Math.abs(weekly) / Math.abs(limit)) : 0;
      return {
        pct: used * 100,
        ok: weekly >= limit,
        text: `已用 ${fmtR(weekly)} / 限額 ${fmtR(limit)}`,
      };
    }
    const pct = Math.max(0, Math.min(100, (weekly / limit) * 100));
    return { pct, ok: weekly <= limit, text: `${fmtR(weekly)} / ${fmtR(limit)}` };
  }

  function renderBot(bot) {
    const b = bot || {};
    const open = asArray(b.open_positions);
    const closed = asArray(b.closed_list).slice().sort((a, c) => {
      return timeValue(pick(c, ["closed_at", "bar_time", "exit_time"])) -
        timeValue(pick(a, ["closed_at", "bar_time", "exit_time"]));
    });
    const market = asArray(b.market);
    const curve = asArray(b.equity_curve).filter((p) => p && isNum(p.equity));
    const bench = b.benchmark || {};
    const progress = weeklyProgress(b);

    const openRows = open.map((p) => {
      const side = sideKey(pick(p, ["side", "direction"]));
      const floating = pick(p, ["floating_r", "unrealized_r", "open_r"]);
      return `<tr>
        <td>${escapeHtml(dash(p.symbol))}</td>
        <td><span class="pill ${side}">${sideLabel(pick(p, ["side", "direction"]))}</span></td>
        <td>${escapeHtml(dash(p.model))}</td>
        <td class="num">${fmtPrice(p.entry)}</td>
        <td class="num">${fmtPrice(pick(p, ["sl", "stop", "stop_loss"]))}</td>
        <td class="num">${fmtPrice(pick(p, ["tp", "take_profit"]))}</td>
        <td class="num">${isNum(pick(p, ["planned_rr", "rr"])) ? Number(pick(p, ["planned_rr", "rr"])).toFixed(2) : "—"}</td>
        <td class="num">${fmtPrice(pick(p, ["current_price", "price", "mark", "last"]))}</td>
        <td class="num ${toneClass(floating)}">${fmtR(floating, 3)}</td>
      </tr>`;
    }).join("");

    const closedRows = closed.map((t) => {
      const side = sideKey(t.side);
      const net = pick(t, ["net_r", "result_r"]);
      return `<tr>
        <td>${escapeHtml(dash(t.symbol))}</td>
        <td><span class="pill ${side}">${sideLabel(t.side)}</span></td>
        <td>${escapeHtml(dash(t.model))}</td>
        <td class="num">${fmtPrice(t.entry)}</td>
        <td class="num">${fmtPrice(t.exit)}</td>
        <td>${escapeHtml(dash(t.reason))}</td>
        <td class="num ${toneClass(net)}">${fmtR(net, 3)}</td>
        <td class="num">${fmtR(t.gross_r, 3)}</td>
        <td class="mono">${fmtTime(pick(t, ["closed_at", "bar_time"]))}</td>
        <td class="num">${fmtNum(t.equity_after)}</td>
      </tr>`;
    }).join("");

    const watch = market.map((m) => {
      const t4 = trendKey(m.trend_4h);
      const t1 = trendKey(m.trend_1h);
      return `<article class="card watch-item">
        <div class="sym">${escapeHtml(dash(m.symbol))}</div>
        <div class="px">${fmtPrice(m.price)}</div>
        <div class="watch-trends">
          <span class="pill ${t4}">4H ${trendLabel(m.trend_4h)}</span>
          <span class="pill ${t1}">1H ${trendLabel(m.trend_1h)}</span>
        </div>
      </article>`;
    }).join("");

    const yearly = asArray(bench.yearly).map((y) =>
      `<span class="pill unknown">${escapeHtml(dash(y.year))} · ${fmtR(y.total_r)}</span>`
    ).join("");

    $("panel-bot").innerHTML = `
      <div class="section">
        <div class="section-head"><h2>績效總覽</h2><span class="hint">${escapeHtml(dash(b.strategy))}</span></div>
        <div class="kpi-grid">
          ${kpi("權益 Equity", `<span class="mono">${fmtNum(b.equity)}</span>`, isNum(b.initial_capital) ? "初始 " + fmtNum(b.initial_capital) : "")}
          ${kpi("PnL", `<span class="${toneClass(b.pnl_usd)}">${fmtUsd(b.pnl_usd)}</span>`, `<span class="${toneClass(b.pnl_pct)}">${fmtPct(b.pnl_pct)}</span>`)}
          ${kpi("已平倉", dash(b.closed_trades), `W ${dash(b.wins)} / BE ${dash(b.breakeven)} / L ${dash(b.losses)}`)}
          ${kpi("WR", fmtRate(b.win_rate))}
          ${kpi("Total R", `<span class="${toneClass(b.total_r)}">${fmtR(b.total_r, 3)}</span>`)}
          ${kpi("Avg R", `<span class="${toneClass(b.avg_r)}">${fmtR(b.avg_r, 3)}</span>`)}
          ${kpi("PF", fmtPf(b.profit_factor))}
          ${kpi("持倉上限", `${open.length} / ${dash(b.max_open)}`)}
        </div>
      </div>
      <div class="section">
        <article class="card progress-card">
          <div class="progress-meta">
            <span>本週 R vs weekly limit</span>
            <span class="mono ${toneClass(b.weekly_r)}">${progress.text}</span>
          </div>
          <div class="bar ${isNum(b.weekly_r) && b.weekly_r >= 0 ? "ok" : ""}"><span style="width:${progress.pct.toFixed(1)}%"></span></div>
        </article>
      </div>
      <div class="section">
        <div class="section-head"><h2>持倉</h2><span class="hint">${open.length} 筆</span></div>
        ${open.length ? `<div class="table-wrap"><table>
          <thead><tr>
            <th>商品</th><th>方向</th><th>Model</th><th class="num">Entry</th><th class="num">SL</th><th class="num">TP</th>
            <th class="num">RR</th><th class="num">現價</th><th class="num">Floating R</th>
          </tr></thead>
          <tbody>${openRows}</tbody>
        </table></div>` : empty("目前無持倉")}
      </div>
      <div class="section">
        <div class="section-head"><h2>權益曲線</h2></div>
        ${curve.length ? `<div class="card chart-card"><div class="chart-box"><canvas id="equity-chart"></canvas></div></div>` : empty("目前無權益曲線資料")}
      </div>
      <div class="section">
        <div class="section-head"><h2>已平倉</h2><span class="hint">最新在前</span></div>
        ${closed.length ? `<div class="table-wrap"><table>
          <thead><tr>
            <th>商品</th><th>方向</th><th>Model</th><th class="num">Entry</th><th class="num">Exit</th><th>原因</th>
            <th class="num">Net R</th><th class="num">Gross R</th><th>平倉時間</th><th class="num">Equity</th>
          </tr></thead>
          <tbody>${closedRows}</tbody>
        </table></div>` : empty("目前無已平倉交易")}
      </div>
      <div class="section">
        <div class="section-head"><h2>市場觀察</h2></div>
        ${market.length ? `<div class="watch-grid">${watch}</div>` : empty("目前無市場資料")}
      </div>
      <div class="section">
        <div class="section-head"><h2>回測基準</h2></div>
        <article class="card bench-card">
          <div class="badge">BACKTEST · 非實盤</div>
          <div class="section-head"><h2>${escapeHtml(dash(bench.label || "v22 backtest"))}</h2></div>
          <div class="bench-stats">
            <div><span>Trades</span><strong>${dash(bench.trades)}</strong></div>
            <div><span>Total R</span><strong class="${toneClass(bench.total_r)}">${fmtR(bench.total_r)}</strong></div>
            <div><span>WR</span><strong>${fmtRate(bench.win_rate)}</strong></div>
            <div><span>PF</span><strong>${fmtPf(bench.profit_factor)}</strong></div>
            <div><span>Max DD</span><strong class="${toneClass(bench.max_drawdown_pct)}">${fmtPct(bench.max_drawdown_pct)}</strong></div>
            <div><span>Sharpe</span><strong>${isNum(bench.sharpe) ? bench.sharpe.toFixed(2) : "—"}</strong></div>
          </div>
          ${yearly ? `<div class="yearly">${yearly}</div>` : ""}
        </article>
      </div>
    `;

    if (curve.length) renderEquityChart("equity-chart", curve);
    $("strategy-label").textContent = b.strategy ? "策略 " + b.strategy : "";
  }

  function tradeKey(t, idx) {
    return String(pick(t, ["key", "id"], "trade-" + idx));
  }

  function tradeCard(t, idx, muted) {
    const key = tradeKey(t, idx);
    const open = state.expanded.has(key);
    const dir = sideKey(t.direction);
    const rTone = outcomeTone(t);
    const tags = asArray(t.tags);
    const flags = asArray(t.review_flags);
    return `<article class="card trade-card ${open ? "is-open" : ""} ${muted ? "planned-section" : ""}" data-key="${escapeHtml(key)}" tabindex="0" role="button" aria-expanded="${open}">
      <div class="trade-top">
        <div>
          <div class="trade-sym">${escapeHtml(dash(t.symbol))}</div>
          <div class="trade-alias">${escapeHtml(dash(t.alias || t.market || ""))}</div>
        </div>
        <div class="mono ${rTone}">${t.status === "closed" ? fmtR(t.result_r) : (t.status === "planned" ? "PLAN" : "OPEN")}</div>
      </div>
      <div class="trade-meta">
        <span class="pill ${dir}">${sideLabel(t.direction)}</span>
        <span class="pill unknown">${escapeHtml(sessionLabel(t.session))}</span>
        <span class="pill unknown">${escapeHtml(dash(t.timeframe))}</span>
        ${t.status === "planned" ? `<span class="pill planned">planned</span>` : ""}
      </div>
      <div class="trade-grid">
        <div><span class="k">Entry</span><span class="v">${fmtPrice(t.entry)}</span></div>
        <div><span class="k">SL</span><span class="v">${fmtPrice(t.sl)}</span></div>
        <div><span class="k">TP</span><span class="v">${fmtPrice(t.tp)}</span></div>
        <div><span class="k">Planned RR</span><span class="v">${isNum(t.planned_rr) ? t.planned_rr.toFixed(2) : "—"}</span></div>
        <div><span class="k">開倉</span><span class="v">${fmtTime(t.opened)}</span></div>
        <div><span class="k">平倉</span><span class="v">${fmtTime(t.closed)}</span></div>
      </div>
      <div class="trade-detail">
        <h3>Setup notes</h3>
        <p>${escapeHtml(t.setup_notes || "無")}</p>
        <h3>Close notes</h3>
        <p>${escapeHtml(t.close_notes || "無")}</p>
        <h3>Tags</h3>
        <div class="chips">${tags.length ? tags.map((x) => `<span class="chip">${escapeHtml(x)}</span>`).join("") : `<span class="chip">無</span>`}</div>
        <h3>Review flags</h3>
        <div class="chips">${flags.length ? flags.map((x) => `<span class="chip flag">${escapeHtml(x)}</span>`).join("") : `<span class="chip">無</span>`}</div>
      </div>
    </article>`;
  }

  function statsTable(title, rows, nameKey, nameFmt) {
    const list = asArray(rows);
    if (!list.length) return `<div>${empty("目前無" + title + "統計")}</div>`;
    const body = list.map((r) => `<tr>
      <td>${escapeHtml(nameFmt(r[nameKey]))}</td>
      <td class="num">${dash(r.closed_count)}</td>
      <td class="num">${dash(r.wins)}/${dash(r.breakeven)}/${dash(r.losses)}</td>
      <td class="num">${fmtRate(r.win_rate_excl_be)}</td>
      <td class="num ${toneClass(r.total_r)}">${fmtR(r.total_r)}</td>
      <td class="num">${fmtPf(r.profit_factor)}</td>
    </tr>`).join("");
    return `<div>
      <div class="section-head"><h2>${title}</h2></div>
      <div class="table-wrap"><table>
        <thead><tr>
          <th>${title}</th><th class="num">筆數</th><th class="num">W/BE/L</th><th class="num">WR excl BE</th><th class="num">Total R</th><th class="num">PF</th>
        </tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </div>`;
  }

  function uniqueSessions(journal) {
    const set = new Set();
    ["open", "closed", "planned"].forEach((k) => {
      asArray(journal[k]).forEach((t) => { if (t && t.session) set.add(t.session); });
    });
    asArray(journal.stats_by_session).forEach((r) => { if (r && r.session) set.add(r.session); });
    return Array.from(set);
  }

  function matchesFilters(t) {
    const f = state.filters;
    if (f.status !== "all" && String(t.status || "") !== f.status) return false;
    if (f.direction !== "all" && sideKey(t.direction) !== f.direction) return false;
    if (f.session !== "all") {
      const sess = t.session || "Unknown";
      if (sess !== f.session) return false;
    }
    return true;
  }

  function renderJournal(journal) {
    const j = journal || {};
    const s = j.summary || {};
    const sessions = uniqueSessions(j);
    const open = asArray(j.open).filter(matchesFilters);
    const closed = asArray(j.closed).filter(matchesFilters).slice().sort((a, b) => {
      return timeValue(b.closed || b.opened) - timeValue(a.closed || a.opened);
    });
    const planned = asArray(j.planned).filter((t) => {
      if (state.filters.status !== "all") return false;
      if (state.filters.direction !== "all" && sideKey(t.direction) !== state.filters.direction) return false;
      if (state.filters.session !== "all" && (t.session || "Unknown") !== state.filters.session) return false;
      return true;
    });
    const curve = asArray(j.cumulative_r_curve).filter((p) => p && isNum(p.cumulative_r));
    const showOpen = state.filters.status !== "closed";
    const showClosed = state.filters.status !== "open";

    const sessionOptions = [`<option value="all">全部時段</option>`]
      .concat(sessions.map((sess) => `<option value="${escapeHtml(sess)}" ${state.filters.session === sess ? "selected" : ""}>${escapeHtml(sessionLabel(sess))} · ${escapeHtml(sess)}</option>`))
      .join("");

    $("panel-journal").innerHTML = `
      <div class="section">
        <div class="section-head"><h2>日誌總覽</h2></div>
        <div class="kpi-grid">
          ${kpi("已平倉", dash(s.closed_count))}
          ${kpi("W / BE / L", `${dash(s.wins)} / ${dash(s.breakeven)} / ${dash(s.losses)}`)}
          ${kpi("WR excl BE", fmtRate(s.win_rate_excl_be))}
          ${kpi("WR incl BE", fmtRate(s.win_rate_incl_be))}
          ${kpi("Total R", `<span class="${toneClass(s.total_r)}">${fmtR(s.total_r)}</span>`)}
          ${kpi("Avg R", `<span class="${toneClass(s.avg_r)}">${fmtR(s.avg_r, 3)}</span>`)}
          ${kpi("Best / Worst", `<span class="pos">${fmtR(s.best)}</span> / <span class="neg">${fmtR(s.worst)}</span>`)}
          ${kpi("PF", fmtPf(s.profit_factor), `持倉 ${dash(s.open_count)} · planned ${dash(s.planned_count)}`)}
        </div>
      </div>
      <div class="section">
        <div class="section-head"><h2>累計 R</h2></div>
        ${curve.length ? `<div class="card chart-card"><div class="chart-box"><canvas id="cumr-chart"></canvas></div></div>` : empty("目前無累計 R 曲線")}
      </div>
      <div class="section">
        <div class="section-head"><h2>篩選</h2></div>
        <div class="filters">
          <label>狀態
            <select id="filter-status">
              <option value="all" ${state.filters.status === "all" ? "selected" : ""}>全部</option>
              <option value="open" ${state.filters.status === "open" ? "selected" : ""}>持倉 open</option>
              <option value="closed" ${state.filters.status === "closed" ? "selected" : ""}>已平倉 closed</option>
            </select>
          </label>
          <label>方向
            <select id="filter-direction">
              <option value="all" ${state.filters.direction === "all" ? "selected" : ""}>全部</option>
              <option value="long" ${state.filters.direction === "long" ? "selected" : ""}>多 Long</option>
              <option value="short" ${state.filters.direction === "short" ? "selected" : ""}>空 Short</option>
            </select>
          </label>
          <label>時段
            <select id="filter-session">${sessionOptions}</select>
          </label>
        </div>
      </div>
      <div class="section">
        <div class="section-head"><h2>持倉</h2><span class="hint">${open.length} 筆</span></div>
        ${showOpen ? (open.length ? `<div class="trade-cards">${open.map((t, i) => tradeCard(t, i, false)).join("")}</div>` : empty("目前無持倉")) : `<div class="hint">已依狀態篩選隱藏持倉</div>`}
      </div>
      <div class="section">
        <div class="section-head"><h2>已平倉</h2><span class="hint">最新在前 · 點一下展開筆記</span></div>
        ${showClosed ? (closed.length ? `<div class="trade-cards">${closed.map((t, i) => tradeCard(t, i, false)).join("")}</div>` : empty("目前無已平倉交易")) : `<div class="hint">已依狀態篩選隱藏已平倉</div>`}
      </div>
      <div class="section planned-section">
        <div class="section-head"><h2>Planned</h2><span class="hint">不列入統計</span></div>
        ${planned.length ? `<div class="trade-cards">${planned.map((t, i) => tradeCard(t, "p" + i, true)).join("")}</div>` : empty("目前無 planned 交易")}
      </div>
      <div class="section">
        <div class="stats-grid">
          ${statsTable("時段", j.stats_by_session, "session", sessionLabel)}
          ${statsTable("方向", j.stats_by_direction, "direction", sideLabel)}
        </div>
      </div>
    `;

    if (curve.length) renderCumRChart("cumr-chart", curve);
    bindJournalUi();
  }

  function bindJournalUi() {
    const status = $("filter-status");
    const direction = $("filter-direction");
    const session = $("filter-session");
    if (status) status.addEventListener("change", () => {
      state.filters.status = status.value;
      renderJournal(state.data && state.data.journal);
    });
    if (direction) direction.addEventListener("change", () => {
      state.filters.direction = direction.value;
      renderJournal(state.data && state.data.journal);
    });
    if (session) session.addEventListener("change", () => {
      state.filters.session = session.value;
      renderJournal(state.data && state.data.journal);
    });
    $("panel-journal").querySelectorAll(".trade-card").forEach((card) => {
      const toggle = () => {
        const key = card.getAttribute("data-key");
        if (state.expanded.has(key)) state.expanded.delete(key);
        else state.expanded.add(key);
        card.classList.toggle("is-open");
        card.setAttribute("aria-expanded", card.classList.contains("is-open") ? "true" : "false");
      };
      card.addEventListener("click", toggle);
      card.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          toggle();
        }
      });
    });
  }

  function renderAll(data) {
    $("generated-at").textContent = fmtTime(data && data.generated_at);
    $("last-scan").textContent = fmtTime(data && data.bot && data.bot.last_scan);
    renderBot(data && data.bot);
    renderJournal(data && data.journal);
    showTab(state.tab);
  }

  function showTab(tab) {
    state.tab = tab;
    const botBtn = $("tab-btn-bot");
    const journalBtn = $("tab-btn-journal");
    const botPanel = $("panel-bot");
    const journalPanel = $("panel-journal");
    const isBot = tab === "bot";
    botBtn.classList.toggle("is-active", isBot);
    journalBtn.classList.toggle("is-active", !isBot);
    botBtn.setAttribute("aria-selected", isBot ? "true" : "false");
    journalBtn.setAttribute("aria-selected", isBot ? "false" : "true");
    botPanel.classList.toggle("hidden", !isBot);
    journalPanel.classList.toggle("hidden", isBot);
    botPanel.hidden = !isBot;
    journalPanel.hidden = isBot;
    requestAnimationFrame(() => {
      if (state.charts.equity) state.charts.equity.resize();
      if (state.charts.cumR) state.charts.cumR.resize();
    });
  }

  async function loadData(isRefresh) {
    if (state.loading) return;
    state.loading = true;
    $("refresh-status").textContent = isRefresh ? "更新中…" : "載入中…";
    try {
      const url = DATA_PATH + "?t=" + Date.now();
      const res = await fetch(url, { cache: "no-store" });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      state.data = data;
      renderAll(data);
      setBanner("");
      $("refresh-status").textContent = "上次刷新 " + fmtTime(new Date().toISOString());
    } catch (err) {
      const msg = "無法讀取 data/dashboard.json（" + (err && err.message ? err.message : "unknown") + "）";
      setBanner(msg, true);
      $("refresh-status").textContent = "更新失敗";
      if (!state.data) {
        $("panel-bot").innerHTML = empty("資料尚未就緒");
        $("panel-journal").innerHTML = empty("資料尚未就緒");
      }
    } finally {
      state.loading = false;
    }
  }

  function bindTabs() {
    document.querySelectorAll(".tab").forEach((btn) => {
      btn.addEventListener("click", () => showTab(btn.getAttribute("data-tab")));
    });
  }

  function start() {
    bindTabs();
    loadData(false);
    state.timer = setInterval(() => loadData(true), REFRESH_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") loadData(true);
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }
})();
