(() => {
  const $ = (id) => document.getElementById(id);
  const out = { d: $("out-d"), h: $("out-h"), m: $("out-m"), s: $("out-s") };
  const sl = $("sl"), hours = $("hours"), probe = $("probe-on");
  const table = $("table"), summary = $("summary"), copy = $("copy");
  const levelHint = $("sl-hint").textContent;
  const fmt = SLH.secondsToTimeString;
  const duration = (n) => n > 0 && n < 1 ? "under 1s" : fmt(n);
  function availability(n) {
    if (n === 0) return "0%";
    if (n < 100 && n.toFixed(4) === "100.0000") return "over 99.9999%";
    return n.toFixed(4) + "%";
  }
  const count = (n) => n + (n === 1 ? " nine" : " nines");
  function formatLevel({ percent, nines }) {
    if (nines === null || Number.isInteger(nines)) return percent + "%";
    // Keep fractional nines legible without rounding a target up to 100%.
    const rounded = Number(percent.toFixed(6));
    return rounded === 100 ? percent + "%" : rounded + "%";
  }
  const length = (row) => row.days === 1
    ? hours.value + (Number(hours.value) === 1 ? " hour" : " hours")
    : row.days + " days";

  let mode = "budget";
  let period = "monthly";
  let rows, level, outage, copyTimer;
  let invalidOutage = false;

  function read(input, parse) {
    try {
      return parse(input.value);
    } catch (error) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-errormessage", "error");
      throw error;
    }
  }

  function integer(input, name, min, max = Number.MAX_SAFE_INTEGER) {
    return read(input, (value) => {
      const n = Number(value);
      if (input.validity.badInput || !Number.isSafeInteger(n) || n < min || n > max) {
        if (max === 24) throw new Error("Enter between 1 and 24 whole hours per day.");
        throw new Error(`${name} must be a whole number of ${min} or more.`);
      }
      return n;
    });
  }

  function outageString() {
    if (invalidOutage) throw new Error("The shared link has an invalid duration. Enter the downtime again.");
    let text = "";
    for (const [unit, input] of Object.entries(out)) {
      const n = integer(input, input.labels[0].textContent, 0);
      if (n) text += n + unit;
    }
    return text || "0s";
  }

  function setOutage(text) {
    const seconds = SLH.timeStringToSeconds(text);
    out.d.value = Math.floor(seconds / 86400);
    out.h.value = Math.floor(seconds % 86400 / 3600);
    out.m.value = Math.floor(seconds % 3600 / 60);
    out.s.value = seconds % 60;
  }

  function loadFromUrl() {
    const p = new URLSearchParams(location.search);
    if (p.get("mode") === "reverse") mode = "reverse";
    if (SLH.periods(24).some((r) => r.key === p.get("period"))) period = p.get("period");
    for (const key of ["sl", "hours", "mttr", "incidents", "probes"]) {
      if (p.has(key)) $(key).value = p.get(key);
    }
    if (p.has("outage")) {
      try { setOutage(p.get("outage")); }
      catch {
        invalidOutage = true;
        for (const input of Object.values(out)) input.value = "";
      }
    }
    probe.checked = p.has("mttr");
    $("options").open = (mode === "budget" && probe.checked) || hours.value !== "24";
  }

  function shareUrl() {
    const url = new URL(location.href);
    const p = new URLSearchParams();
    if (mode === "reverse") {
      p.set("mode", "reverse");
      p.set("outage", outage);
    } else {
      p.set("sl", sl.value.trim());
      if (probe.checked) {
        for (const key of ["mttr", "incidents", "probes"]) p.set(key, $(key).value.trim());
      }
    }
    if (hours.value !== "24") p.set("hours", hours.value);
    if (period !== "monthly") p.set("period", period);
    url.search = p;
    return url.href;
  }

  function resetCopy() {
    clearTimeout(copyTimer);
    copy.querySelector("span").textContent = "Copy link";
    $("manual").hidden = true;
  }

  copy.addEventListener("click", async () => {
    const url = shareUrl();
    resetCopy();
    try {
      await navigator.clipboard.writeText(url);
      if (copy.disabled || shareUrl() !== url) return;
      copy.querySelector("span").textContent = "Copied!";
      copyTimer = setTimeout(resetCopy, 2000);
    } catch {
      if (copy.disabled || shareUrl() !== url) return;
      const input = $("manual").querySelector("input");
      $("manual").hidden = false;
      input.value = url;
      input.focus();
      input.select();
    }
  });

  const unit = { daily: "day", weekly: "week", monthly: "month", quarterly: "quarter", yearly: "year" };
  const seconds = (n) => n.toLocaleString("en-US", {
    maximumSignificantDigits: 10,
  }) + " s";

  function drawOutage(row) {
    const flat = row.downtime === 0;
    const elapsed = row.downtime >= 86400 * 1000 ? seconds(row.downtime) : duration(row.downtime);
    $("timing").hidden = false;
    $("timing").classList.remove("pending");
    $("timing").classList.toggle("flat", flat);
    $("elapsed").textContent = elapsed;
    // The bracket measures the interruption, not the full reporting window.
    const gap = Math.min(100, elapsed.length * 5 + 10);
    $("dimension").setAttribute("d", `M160 134H${270 - gap}M${270 + gap} 134H380M166 130l-6 4 6 4M374 130l6 4-6 4`);
  }

  function explain(row, reverse) {
    const windowTime = seconds(row.seconds);
    const downtime = seconds(row.downtime);
    const calculation = reverse
      ? `1 − ${downtime} / ${windowTime}`
      : level.nines === null
        ? `${windowTime} × (1 − ${formatLevel(level)})`
        : `${windowTime} × 10<sup>−${level.nines}</sup>`;
    const result = reverse ? availability(row.availability) : downtime;
    const expression = reverse && row.downtime > row.seconds ? `max(0, ${calculation})` : calculation;
    $("working").innerHTML = `<i>${reverse ? "Availability" : "Budget"}</i><span>${expression} ≈ <strong>${result}</strong></span>`;

    if (row.frequency != null) {
      const interval = `(${downtime} − ${seconds(row.repair)}) / (${Number($("incidents").value)} × ${Number($("probes").value)})`;
      $("working").insertAdjacentHTML("beforeend", `<i>Probe interval</i><span>${interval} ≈ <strong>${seconds(row.frequency)}</strong></span>`);
    }
    $("scenario").textContent = onCallNote(row, reverse);
  }

  function onCallNote(row, reverse) {
    const windowName = unit[row.key];
    if (reverse) {
      if (row.downtime > row.seconds) {
        return `The outage exceeds this ${windowName}’s service window. Count only the part of the outage that falls inside the window before comparing periods.`;
      }
      return `The service was available for ${seconds(row.seconds - row.downtime)} out of ${seconds(row.seconds)} this ${windowName}. Count only outages that overlap the service window.`;
    }
    if (row.downtime === 0) {
      return "At 100% availability, any interruption misses the target. Check how your team counts planned maintenance and partial failures.";
    }
    if (row.frequency === null) {
      return `Repairs alone need ${fmt(row.repair)} this ${windowName}. Even with instant detection, there’s no time left for a failed check. Try reducing the repair time or the incident count.`;
    }
    if (row.frequency !== undefined) {
      const incidents = Number($("incidents").value);
      const probes = Number($("probes").value);
      const checks = probes === 1 ? "one failed check" : `${probes} consecutive failed checks`;
      const events = incidents === 1 ? "one incident" : `${incidents} incidents`;
      return `After reserving ${fmt(row.repair)} for repairs, you have ${seconds(row.downtime - row.repair)} to detect ${events}. If an alert takes ${checks}, leave at most ${seconds(row.frequency)} between checks.`;
    }
    const rollback = 600;
    if (rollback > row.downtime) {
      return `A 10-minute rollback would exceed this ${windowName}’s entire budget by ${duration(rollback - row.downtime)}, even with instant detection.`;
    }
    const spent = (rollback / row.downtime).toLocaleString("en-US", { style: "percent", maximumSignificantDigits: 3 });
    return `A 10-minute rollback during a full outage would use ${spent} of this ${windowName}’s budget. That leaves ${duration(row.downtime - rollback)} for detection and any other downtime.`;
  }

  function updateSummary() {
    resetCopy();
    const row = rows.find((r) => r.key === period);
    const reverse = mode === "reverse";
    const title = row.label + (reverse ? " availability" : " downtime budget");
    const value = reverse ? availability(row.availability) : duration(row.downtime);
    const context = reverse ? fmt(row.downtime) + " of downtime" : formatLevel(level) + " availability";
    const schedule = Number(hours.value) === 24 ? "" : ` at ${Number(hours.value)} h/day`;
    const answer = `<strong class="value">${value}</strong>`;
    summary.innerHTML = reverse
      ? `<strong>${fmt(row.downtime)}</strong> of downtime per ${unit[row.key]} gives you ${answer} availability${schedule}.`
      : `<strong>${formatLevel(level)}</strong> availability allows ${answer} of downtime per ${unit[row.key]}${schedule}.`;
    drawOutage(row);
    explain(row, reverse);
    document.title = `${context} · ${title} · Service Level Helper`;
    try { history.replaceState(null, "", shareUrl()); } catch { /* Restricted viewer. */ }
  }

  function probeCell(row) {
    const share = row.downtime ? Math.min(row.repair / row.downtime, 1) : 1;
    const interval = row.frequency === null
      ? `<span class="na">Not achievable</span><small>Repairs need ${fmt(row.repair)}</small>`
      : duration(row.frequency);
    return `<td class="interval">${interval}<div class="bar" aria-hidden="true"><i style="width:${share * 100}%"></i></div></td>`;
  }

  function renderTable(probing) {
    const reverse = mode === "reverse";
    table.classList.toggle("probing", probing);
    table.innerHTML = `<thead><tr><th scope="col">Period</th><th scope="col" class="length">Length</th>
      ${probing ? "" : '<th scope="col" class="window">Service time</th>'}
      <th scope="col">${reverse ? "Availability" : "Max downtime"}</th>
      ${probing ? '<th scope="col">Probe at least every</th>' : ""}</tr></thead>
      <tbody>${rows.map((row) => `<tr>
        <th scope="row"><label>
          <input type="radio" name="period" value="${row.key}" ${row.key === period ? "checked" : ""}>
          <span>${row.label}<small class="short-length">${length(row)}</small></span>
        </label></th>
        <td class="length">${length(row)}</td>
        ${probing ? "" : `<td class="window">${seconds(row.seconds)}</td>`}
        <td class="num">${reverse ? availability(row.availability) : duration(row.downtime)}
          ${reverse && !row.availability ? '<small>Full period offline</small>' : ""}</td>
        ${probing ? probeCell(row) : ""}
      </tr>`).join("")}</tbody>`;
    $("legend").hidden = !probing;
    if (probing && rows.every((r) => r.frequency === null)) {
      $("warning").textContent = "Repairs use up every budget. Try a shorter repair time or fewer incidents.";
      $("warning").hidden = false;
    }
  }

  function render() {
    const probing = mode === "budget" && probe.checked;
    $("probe-fields").hidden = !probing;
    $("settings").textContent = hours.value && hours.validity.valid
      ? Number(hours.value) + " h/day" + (probing ? " · Probes on" : "") : "";
    $("error").hidden = $("warning").hidden = $("legend").hidden = true;
    $("minus").disabled = Number(hours.value) === 1;
    $("plus").disabled = Number(hours.value) === 24;
    $("breakdown").hidden = false;
    for (const input of document.querySelectorAll("[aria-invalid]")) {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-errormessage");
    }
    for (const el of document.querySelectorAll("[data-for]")) el.hidden = el.dataset.for !== mode;
    for (const b of document.querySelectorAll("[data-mode]")) b.setAttribute("aria-pressed", b.dataset.mode === mode);
    $("suffix").textContent = sl.value.trim().endsWith("%") ? "" : "%";
    $("nines").textContent = "";
    $("sl-hint").textContent = levelHint;
    level = null;

    try {
      if (mode === "budget") {
        level = read(sl, SLH.parseServiceLevel);
        const digits = String(level.percent).replace(".", "");
        const nines = level.nines ?? (level.percent === 90 ? 1 : /^99(\.9+)?$/.test(level.percent) ? digits.length : null);
        if (nines) $("nines").textContent = count(nines);
        if (level.nines !== null) {
          $("suffix").textContent = "";
          $("sl-hint").textContent = `${count(level.nines)} means ${formatLevel(level)}. For ${level.nines}%, include the % sign.`;
        }
      } else {
        outage = outageString();
      }
      const h = integer(hours, "Hours per day", 1, 24);
      rows = mode === "budget" ? SLH.downtimeBudget(sl.value, h).rows : SLH.reverse(outage, h);
      if (probing) {
        const incidents = integer($("incidents"), "Incidents", 1);
        const probes = integer($("probes"), "Probes to alert", 1);
        rows = read($("mttr"), (mttr) => SLH.probeFrequency(rows, mttr, incidents, probes));
      }
      copy.disabled = false;
      renderTable(probing);
      updateSummary();
    } catch (error) {
      resetCopy();
      copy.disabled = true;
      table.replaceChildren();
      $("breakdown").hidden = true;
      $("timing").hidden = false;
      $("timing").classList.add("pending");
      $("elapsed").textContent = "";
      summary.textContent = "Check your inputs to see results.";
      document.title = "Service Level Helper";
      const invalid = $("form").querySelector("[aria-invalid]");
      if ($("options").contains(invalid)) $("options").open = true;
      const field = invalid?.closest(".level-input, .duration, .hours, .pair") ?? invalid ?? $("outage-hint");
      field.after($("error"));
      $("error").textContent = error.message;
      $("error").hidden = false;
    }
    for (const b of document.querySelectorAll("[data-sl]")) {
      b.setAttribute("aria-pressed", level?.percent === Number(b.dataset.sl));
    }
  }

  for (const b of document.querySelectorAll("[data-mode]")) {
    b.addEventListener("click", () => { mode = b.dataset.mode; render(); });
  }
  for (const b of document.querySelectorAll("[data-sl]")) {
    b.addEventListener("click", () => { sl.value = b.dataset.sl; render(); });
  }
  $("minus").addEventListener("click", () => { hours.stepDown(); render(); });
  $("plus").addEventListener("click", () => { hours.stepUp(); render(); });
  table.addEventListener("click", (event) => {
    const row = event.target.closest("tbody tr");
    if (!row || event.target.closest("label") || !window.getSelection().isCollapsed) return;
    const radio = row.querySelector("input");
    radio.focus({ preventScroll: true });
    radio.click();
  });
  $("form").addEventListener("input", (event) => {
    if (Object.values(out).includes(event.target)) invalidOutage = false;
    if (event.target.name === "period") {
      period = event.target.value;
      updateSummary();
    } else if (!event.target.readOnly) render();
  });
  $("form").addEventListener("submit", (event) => event.preventDefault());

  loadFromUrl();
  render();
})();
