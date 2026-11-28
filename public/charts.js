/* ==========================================================================
   charts.js — StudyTrack Chart Component (adapter / wrapper)
   --------------------------------------------------------------------------
   Component-Based Development (CBD) for Deliverable 10.

   THIRD-PARTY COMPONENT : Chart.js 4.4.1 (MIT license) — https://www.chartjs.org
   LOADED FROM           : jsDelivr CDN (see <script> tag in index.html)

   Why a wrapper? The rest of StudyTrack never calls Chart.js directly. It only
   uses the small public interface below (StudyTrackCharts). If the chart
   library is ever replaced (e.g. by ApexCharts or Google Charts), only this
   file changes — app.js stays the same. This is loose coupling through a
   well-defined interface, the core idea of CBD.

   NEW: if the Chart.js CDN cannot be reached (no internet, blocked network), every
   chart below is still drawn by a small built-in canvas renderer, so the reports
   always show their charts.

   PUBLIC INTERFACE
     StudyTrackCharts.bar(canvasId,        { labels, values, passMark, label, college })
     StudyTrackCharts.doughnut(canvasId,   { labels, values, colors })
     StudyTrackCharts.groupedBar(canvasId, { labels, series:[{name, values, color}], college, counts })
     StudyTrackCharts.stackedBar(canvasId, { labels, series:[{name, values, color}] })
     StudyTrackCharts.destroyAll()         // call before the page is re-rendered
   ========================================================================== */
const StudyTrackCharts = (() => {

  const COLOR = {
    pass:   '#168568',
    fail:   '#c2414b',
    purple: '#7650d8',
    amber:  '#edaa45',
    line:   '#b7791f',
    grid:   '#e8e0f2',
    ink:    '#776e89',
    other:  '#cfc6e0'
  };
  const SERIES_COLORS = ['#7650d8', '#edaa45', '#168568', '#c2414b'];

  const instances = {};          // canvasId -> Chart object (or fallback handle)

  /* Is the third-party library available (CDN loaded)? */
  function isLoaded() {
    return typeof window.Chart === 'function';
  }

  /* Remove one chart so its canvas can be reused */
  function destroy(id) {
    if (instances[id]) { instances[id].destroy(); delete instances[id]; }
  }

  function destroyAll() {
    Object.keys(instances).forEach(destroy);
  }

  /* Create a chart with Chart.js, or – when the library is missing – draw it with the built-in renderer */
  function mount(id, config, spec) {
    const canvas = document.getElementById(id);
    if (!canvas) return null;

    destroy(id);

    if (!isLoaded()) {
      instances[id] = paintFallback(canvas, spec);
      return instances[id];
    }

    config.options = Object.assign({ responsive: true, maintainAspectRatio: false }, config.options);
    instances[id] = new window.Chart(canvas, config);
    return instances[id];
  }

  /* College scale axis: 1.00 at the top, 5.00 at the bottom (lower grade = better).
     Bars are anchored at 5.00 so a better grade gives a taller bar. */
  const collegeAxis = {
    reverse: true,
    min: 1,
    max: 5,
    ticks: { color: COLOR.ink, stepSize: 0.5, callback: v => Number(v).toFixed(2) },
    grid:  { color: COLOR.grid }
  };

  const axisStyle = {
    ticks: { color: COLOR.ink },
    grid:  { color: COLOR.grid }
  };

  /* A count axis: starts at 0 and only shows whole numbers */
  const countAxis = (stacked = false) => ({
    beginAtZero: true,
    stacked,
    ticks: { color: COLOR.ink, precision: 0 },
    grid:  { color: COLOR.grid }
  });

  const xAxis = (stacked = false) => ({ stacked, ticks: { color: COLOR.ink }, grid: { display: false } });

  /* --- Bar chart with a dashed "passing grade" line --- */
  function bar(id, { labels, values, passMark, label = 'Grade', college = false }) {
    const passes = v => (college ? v <= passMark : v >= passMark);
    const datasets = [{
      type: 'bar',
      label,
      data: values,
      backgroundColor: values.map(v => (v === null ? COLOR.grid : passes(v) ? COLOR.pass : COLOR.fail)),
      borderRadius: 6,
      maxBarThickness: 46
    }];
    if (college) datasets[0].base = 5;

    if (typeof passMark === 'number') {
      datasets.push({
        type: 'line',
        label: `Passing grade (${college ? passMark.toFixed(2) : passMark})`,
        data: labels.map(() => passMark),
        borderColor: COLOR.line,
        borderDash: [6, 5],
        borderWidth: 2,
        pointRadius: 0
      });
    }

    return mount(id, {
      data: { labels, datasets },
      options: {
        scales: {
          y: college ? collegeAxis : Object.assign({ min: 0, max: 100 }, axisStyle),
          x: xAxis()
        },
        plugins: { legend: { position: 'bottom' } }
      }
    }, {
      kind: 'bar', labels, college, passMark,
      series: [{ name: label, values, colors: values.map(v => (v === null ? COLOR.grid : passes(v) ? COLOR.pass : COLOR.fail)) }]
    });
  }

  /* --- Doughnut chart (e.g. passing vs. needs attention) --- */
  function doughnut(id, { labels, values, colors = [COLOR.pass, COLOR.fail] }) {
    return mount(id, {
      type: 'doughnut',
      data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 2 }] },
      options: { cutout: '62%', plugins: { legend: { position: 'bottom' } } }
    }, { kind: 'doughnut', labels, values, colors });
  }

  /* --- Grouped bar chart (e.g. section comparison). counts:true → a 0..n axis for "how many" charts --- */
  function groupedBar(id, { labels, series, college = false, counts = false }) {
    const yAxis = college ? collegeAxis : counts ? countAxis() : Object.assign({ min: 0, max: 100 }, axisStyle);
    return mount(id, {
      type: 'bar',
      data: {
        labels,
        datasets: series.map((s, i) => ({
          label: s.name,
          data: s.values,
          backgroundColor: s.color || SERIES_COLORS[i % SERIES_COLORS.length],
          borderRadius: 5,
          base: college ? 5 : undefined
        }))
      },
      options: {
        scales: { y: yAxis, x: xAxis() },
        plugins: { legend: { position: 'bottom' } }
      }
    }, {
      kind: 'grouped', labels, college, counts,
      series: series.map((s, i) => ({ name: s.name, values: s.values, color: s.color || SERIES_COLORS[i % SERIES_COLORS.length] }))
    });
  }

  /* --- Stacked bar chart (e.g. passed / failed / other per section) --- */
  function stackedBar(id, { labels, series }) {
    return mount(id, {
      type: 'bar',
      data: {
        labels,
        datasets: series.map((s, i) => ({
          label: s.name,
          data: s.values,
          backgroundColor: s.color || SERIES_COLORS[i % SERIES_COLORS.length],
          maxBarThickness: 70
        }))
      },
      options: {
        scales: { y: countAxis(true), x: xAxis(true) },
        plugins: { legend: { position: 'bottom' } }
      }
    }, {
      kind: 'stacked', labels,
      series: series.map((s, i) => ({ name: s.name, values: s.values, color: s.color || SERIES_COLORS[i % SERIES_COLORS.length] }))
    });
  }


  /* ------------------------------------------------------------------------
     Built-in canvas renderer (used only when Chart.js could not be loaded)
     ------------------------------------------------------------------------ */
  function paintFallback(canvas, spec) {
    const box = canvas.parentElement;
    let frame = 0;

    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const W = Math.max(box.clientWidth, 240);
      const H = Math.max(box.clientHeight, 200);
      canvas.style.position = 'absolute';
      canvas.style.left = '0';
      canvas.style.top = '0';
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);

      const ctx = canvas.getContext('2d');
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.textBaseline = 'middle';

      if (spec.kind === 'doughnut') drawDoughnut(ctx, W, H, spec);
      else drawBars(ctx, W, H, spec);
    }

    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    }

    draw();
    let observer = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(schedule);
      observer.observe(box);
    } else {
      window.addEventListener('resize', schedule);
    }

    return {
      destroy() {
        cancelAnimationFrame(frame);
        if (observer) observer.disconnect(); else window.removeEventListener('resize', schedule);
      }
    };
  }

  /* Legend (centered, wraps to more rows when needed). Returns the height it used. */
  function drawLegend(ctx, W, H, items) {
    const rowH = 20, gap = 18, box = 11;
    const widths = items.map(it => box + 6 + ctx.measureText(it.label).width);
    const rows = [[]];
    let used = 0;
    items.forEach((it, i) => {
      if (used + widths[i] > W - 20 && rows[rows.length - 1].length) { rows.push([]); used = 0; }
      rows[rows.length - 1].push(i);
      used += widths[i] + gap;
    });
    const total = rows.length * rowH;
    rows.forEach((row, r) => {
      const rowWidth = row.reduce((s, i) => s + widths[i], 0) + gap * (row.length - 1);
      let x = (W - rowWidth) / 2;
      const y = H - total + r * rowH + rowH / 2;
      row.forEach(i => {
        const it = items[i];
        ctx.fillStyle = it.color;
        if (it.dashed) {
          ctx.strokeStyle = it.color; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
          ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + box, y); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.fillRect(x, y - box / 2, box, box);
        }
        ctx.fillStyle = COLOR.ink;
        ctx.textAlign = 'left';
        ctx.fillText(it.label, x + box + 6, y);
        x += widths[i] + gap;
      });
    });
    return total + 6;
  }

  function fitText(ctx, text, maxWidth) {
    let t = String(text);
    if (ctx.measureText(t).width <= maxWidth) return t;
    while (t.length > 1 && ctx.measureText(`${t}…`).width > maxWidth) t = t.slice(0, -1);
    return `${t}…`;
  }

  function niceMax(v) {
    if (v <= 5) return 5;
    const step = Math.pow(10, Math.floor(Math.log10(v)));
    return Math.ceil(v / step) * step;
  }

  function drawBars(ctx, W, H, spec) {
    const { labels, series, college } = spec;
    const stacked = spec.kind === 'stacked';
    const counts = spec.counts || stacked;

    const legend = [];
    if (spec.kind === 'bar') {
      legend.push({ label: series[0].name, color: COLOR.pass });
      if (typeof spec.passMark === 'number') {
        legend.push({ label: `Passing grade (${college ? spec.passMark.toFixed(2) : spec.passMark})`, color: COLOR.line, dashed: true });
      }
    } else {
      series.forEach(s => legend.push({ label: s.name, color: s.color }));
    }
    const legendH = drawLegend(ctx, W, H, legend);

    const plot = { x: 50, y: 14, w: W - 50 - 14, h: H - 14 - 26 - legendH };
    if (plot.w < 40 || plot.h < 40) return;

    /* y axis */
    let yOf, ticks;
    if (college) {
      yOf = v => plot.y + ((v - 1) / 4) * plot.h;
      ticks = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
    } else if (counts) {
      const sums = stacked
        ? labels.map((_, i) => series.reduce((s, ser) => s + (Number(ser.values[i]) || 0), 0))
        : series.flatMap(s => s.values.map(v => Number(v) || 0));
      const max = niceMax(Math.max(1, ...sums));
      const step = Math.max(1, Math.ceil(max / 5));
      yOf = v => plot.y + plot.h - (v / max) * plot.h;
      ticks = []; for (let t = 0; t <= max; t += step) ticks.push(t);
    } else {
      yOf = v => plot.y + plot.h - (v / 100) * plot.h;
      ticks = [0, 20, 40, 60, 80, 100];
    }
    const baseline = college ? yOf(5) : yOf(0);

    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ticks.forEach(t => {
      const y = Math.round(yOf(t)) + 0.5;
      ctx.strokeStyle = COLOR.grid;
      ctx.beginPath(); ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.w, y); ctx.stroke();
      ctx.fillStyle = COLOR.ink;
      ctx.fillText(college ? t.toFixed(2) : String(t), plot.x - 8, y);
    });

    /* bars */
    const n = labels.length;
    const groupW = plot.w / n;
    ctx.textAlign = 'center';
    labels.forEach((label, i) => {
      const gx = plot.x + i * groupW;

      if (stacked) {
        const bw = Math.min(groupW * 0.55, 70);
        const x = gx + (groupW - bw) / 2;
        let acc = 0;
        series.forEach(s => {
          const v = Number(s.values[i]) || 0;
          if (!v) return;
          ctx.fillStyle = s.color;
          ctx.fillRect(x, yOf(acc + v), bw, yOf(acc) - yOf(acc + v));
          acc += v;
        });
      } else {
        const inner = Math.min(groupW * 0.72, series.length * 46);
        const bw = inner / series.length;
        series.forEach((s, k) => {
          const v = s.values[i];
          if (v === null || v === undefined) return;
          const x = gx + (groupW - inner) / 2 + k * bw + 1;
          const top = yOf(v);
          ctx.fillStyle = (s.colors && s.colors[i]) || s.color || COLOR.pass;
          const h = Math.abs(baseline - top);
          ctx.fillRect(x, Math.min(top, baseline), bw - 2, h);
          ctx.fillStyle = COLOR.ink;
          ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
          ctx.fillText(college ? Number(v).toFixed(2) : String(v), x + (bw - 2) / 2, Math.min(top, baseline) - 8);
          ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
        });
      }

      ctx.fillStyle = COLOR.ink;
      ctx.fillText(fitText(ctx, label, groupW - 6), gx + groupW / 2, plot.y + plot.h + 14);
    });

    /* dashed passing-grade line */
    if (typeof spec.passMark === 'number') {
      const y = yOf(spec.passMark);
      ctx.strokeStyle = COLOR.line; ctx.lineWidth = 2; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.moveTo(plot.x, y); ctx.lineTo(plot.x + plot.w, y); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function drawDoughnut(ctx, W, H, spec) {
    const { labels, values, colors } = spec;
    const legend = labels.map((l, i) => ({ label: `${l} (${values[i] || 0})`, color: colors[i % colors.length] }));
    const legendH = drawLegend(ctx, W, H, legend);

    const cx = W / 2, cy = (H - legendH) / 2;
    const r = Math.max(30, Math.min(W / 2 - 12, (H - legendH) / 2 - 8));
    const total = values.reduce((a, b) => a + (Number(b) || 0), 0);

    if (!total) {
      ctx.strokeStyle = COLOR.grid; ctx.lineWidth = r * 0.38;
      ctx.beginPath(); ctx.arc(cx, cy, r * 0.81, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = COLOR.ink; ctx.textAlign = 'center'; ctx.fillText('No data yet', cx, cy);
      return;
    }

    let angle = -Math.PI / 2;
    values.forEach((v, i) => {
      const slice = ((Number(v) || 0) / total) * Math.PI * 2;
      if (!slice) return;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, r, angle, angle + slice);
      ctx.closePath();
      ctx.fillStyle = colors[i % colors.length];
      ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      angle += slice;
    });

    ctx.globalCompositeOperation = 'destination-out';          // punch the hole
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';

    ctx.fillStyle = '#241b35';
    ctx.textAlign = 'center';
    ctx.font = '700 20px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillText(String(total), cx, cy - 6);
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.fillStyle = COLOR.ink;
    ctx.fillText('total', cx, cy + 12);
  }

  return { isLoaded, bar, doughnut, groupedBar, stackedBar, destroyAll };
})();
