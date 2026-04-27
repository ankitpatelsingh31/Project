const defaultTasks = [
  {
    id: "L",
    name: "Low",
    basePriority: 1,
    release: 0,
    work: 7,
    criticalStart: 0,
    criticalLength: 5,
    deadline: 16,
  },
  {
    id: "H",
    name: "High",
    basePriority: 3,
    release: 2,
    work: 3,
    criticalStart: 0,
    criticalLength: 1,
    deadline: 8,
  },
  {
    id: "M",
    name: "Medium",
    basePriority: 2,
    release: 3,
    work: 5,
    criticalStart: null,
    criticalLength: 0,
    deadline: 14,
  },
];

const protocolLabels = {
  none: "Fixed priority",
  inheritance: "Fixed priority + inheritance",
  ceiling: "Fixed priority + ceiling",
};

const palette = ["low", "medium", "high", "extra-a", "extra-b", "extra-c"];
const protocols = ["none", "inheritance", "ceiling"];
let taskDefinitions = structuredClone(defaultTasks);
let lastResult = null;
let liveTimer = null;
let liveTick = 0;

const loginView = document.querySelector("#loginView");
const appView = document.querySelector("#appView");
const loginForm = document.querySelector("#loginForm");
const usernameInput = document.querySelector("#username");
const passwordInput = document.querySelector("#password");
const loginMessage = document.querySelector("#loginMessage");
const logoutBtn = document.querySelector("#logoutBtn");
const baselineBtn = document.querySelector("#baselineBtn");
const liveBtn = document.querySelector("#liveBtn");
const protocolSelect = document.querySelector("#protocol");
const durationInput = document.querySelector("#duration");
const durationValue = document.querySelector("#durationValue");
const runBtn = document.querySelector("#runBtn");
const compareBtn = document.querySelector("#compareBtn");
const addTaskBtn = document.querySelector("#addTaskBtn");
const resetBtn = document.querySelector("#resetBtn");
const exportBtn = document.querySelector("#exportBtn");
const timelineEl = document.querySelector("#timeline");
const eventSummaryEl = document.querySelector("#eventSummary");
const eventListEl = document.querySelector("#eventList");
const taskTableEl = document.querySelector("#taskTable");
const comparisonEl = document.querySelector("#comparison");
const comparePanel = document.querySelector("#comparePanel");
const validationMessage = document.querySelector("#validationMessage");
const actionStatus = document.querySelector("#actionStatus");

function showApp() {
  loginView.classList.add("is-hidden");
  appView.classList.remove("is-hidden");
  refreshAll();
}

function showLogin(message = "", isError = false) {
  appView.classList.add("is-hidden");
  loginView.classList.remove("is-hidden");
  loginMessage.textContent = message;
  loginMessage.classList.toggle("error", isError);
  usernameInput.focus();
}

function setStatus(message) {
  actionStatus.textContent = message;
}

function flashSimulationResults() {
  const panels = document.querySelectorAll(
    ".summary-grid .metric, .timeline-panel, .event-panel, .compare-panel"
  );
  panels.forEach((panel) => panel.classList.remove("is-refreshed"));
  window.requestAnimationFrame(() => {
    panels.forEach((panel) => panel.classList.add("is-refreshed"));
  });
}

function stopLiveSimulation(message = "Live simulation stopped.") {
  if (liveTimer) {
    window.clearInterval(liveTimer);
    liveTimer = null;
  }
  liveTick = 0;
  liveBtn.textContent = "Start live";
  liveBtn.classList.remove("is-live");
  document
    .querySelectorAll(".tick.is-current")
    .forEach((tick) => tick.classList.remove("is-current"));
  if (message) setStatus(message);
}

function markLiveTick() {
  if (!lastResult || liveTick >= lastResult.timeline.length) {
    stopLiveSimulation("Live simulation completed.");
    return;
  }

  document
    .querySelectorAll(".tick.is-current")
    .forEach((tick) => tick.classList.remove("is-current"));
  document
    .querySelectorAll(`.tick[data-time="${liveTick}"]`)
    .forEach((tick) => tick.classList.add("is-current"));
  setStatus(`Live simulation running: t=${liveTick}`);
  liveTick += 1;
}

function toggleLiveSimulation() {
  if (liveTimer) {
    stopLiveSimulation();
    return;
  }

  runSelected();
  liveTick = 0;
  liveBtn.textContent = "Stop live";
  liveBtn.classList.add("is-live");
  markLiveTick();
  liveTimer = window.setInterval(markLiveTick, 650);
}

function numberOrNull(value) {
  if (value === "" || value === null || value === undefined) return null;
  return Number(value);
}

function normalizeTask(task, index) {
  const work = Math.max(1, Math.trunc(Number(task.work) || 1));
  const requestedCriticalLength = Math.max(
    0,
    Math.trunc(Number(task.criticalLength) || 0)
  );
  const requestedCriticalStart =
    requestedCriticalLength === 0
      ? null
      : Math.max(0, Math.trunc(Number(task.criticalStart) || 0));
  const criticalStart =
    requestedCriticalStart === null ? null : Math.min(requestedCriticalStart, work - 1);
  const criticalLength =
    criticalStart === null
      ? 0
      : Math.min(requestedCriticalLength, work - criticalStart);
  const taskKey = `${task.id} ${task.name}`.toLowerCase();
  const knownClass = taskKey.includes("high")
    ? "high"
    : taskKey.includes("medium")
      ? "medium"
      : taskKey.includes("low")
        ? "low"
        : null;

  return {
    id: task.id || `T${index + 1}`,
    name: task.name?.trim() || `Task ${index + 1}`,
    basePriority: Math.max(1, Math.trunc(Number(task.basePriority) || 1)),
    release: Math.max(0, Math.trunc(Number(task.release) || 0)),
    work,
    criticalStart,
    criticalLength,
    deadline: Math.max(1, Math.trunc(Number(task.deadline) || 1)),
    className: knownClass || palette[index % palette.length],
  };
}

function validateTasks(tasks) {
  const errors = [];
  const ids = new Set();

  for (const task of tasks) {
    if (ids.has(task.id)) errors.push(`Duplicate task id ${task.id}.`);
    ids.add(task.id);
    if (task.criticalLength > 0 && task.criticalStart + task.criticalLength > task.work) {
      errors.push(`${task.name} critical section must fit inside total work.`);
    }
    if (task.deadline <= task.release) {
      errors.push(`${task.name} deadline must be after release time.`);
    }
  }

  return errors;
}

function getTasks() {
  return taskDefinitions.map(normalizeTask);
}

function cloneTasks(tasks) {
  return tasks.map((task) => ({
    ...task,
    remaining: task.work,
    executed: 0,
    effectivePriority: task.basePriority,
    blockedTicks: 0,
    finishedAt: null,
    released: false,
  }));
}

function isInCriticalSection(task) {
  if (task.criticalStart === null) return false;
  return (
    task.executed >= task.criticalStart &&
    task.executed < task.criticalStart + task.criticalLength
  );
}

function wantsResource(task) {
  return task.criticalLength > 0 && isInCriticalSection(task);
}

function compareByPriority(left, right) {
  if (left.effectivePriority !== right.effectivePriority) {
    return right.effectivePriority - left.effectivePriority;
  }
  if (left.release !== right.release) return left.release - right.release;
  return left.id.localeCompare(right.id);
}

function highestPriority(tasks) {
  return tasks.reduce((best, task) => {
    if (!best) return task;
    return compareByPriority(task, best) < 0 ? task : best;
  }, null);
}

function getTaskById(tasks, taskId) {
  return tasks.find((task) => task.id === taskId) ?? null;
}

function simulate(protocol, duration, sourceTasks = getTasks()) {
  const cleanTasks = sourceTasks.map(normalizeTask);
  const tasks = cloneTasks(cleanTasks);
  const resource = {
    owner: null,
    ceiling: Math.max(
      1,
      ...tasks
        .filter((task) => task.criticalLength > 0)
        .map((task) => task.basePriority)
    ),
  };
  const events = [];
  const timeline = [];
  let previousRunning = null;
  let previousTopReady = null;

  for (let time = 0; time < duration; time += 1) {
    for (const task of tasks) {
      if (!task.released && task.release === time) {
        task.released = true;
        events.push(`[t=${time}] ${task.name} released.`);
      }
    }

    for (const task of tasks) {
      task.effectivePriority = task.basePriority;
    }

    const ready = tasks.filter((task) => task.released && task.remaining > 0);
    const topReady = highestPriority(ready);
    const blocked = new Map();

    for (const task of ready) {
      const resourceBusy = resource.owner && resource.owner !== task.id;
      if (wantsResource(task) && resourceBusy) {
        blocked.set(task.id, "waiting for shared resource");
      }
    }

    if (protocol === "inheritance" && blocked.size > 0 && resource.owner) {
      const owner = getTaskById(tasks, resource.owner);
      const blockedByOwner = ready.filter(
        (task) => blocked.has(task.id) && wantsResource(task)
      );
      const donor = highestPriority(blockedByOwner);
      if (owner && donor && owner.effectivePriority < donor.basePriority) {
        owner.effectivePriority = donor.basePriority;
        events.push(
          `[t=${time}] ${owner.name} inherits priority ${donor.basePriority} from ${donor.name}.`
        );
      }
    }

    if (protocol === "ceiling" && resource.owner) {
      const owner = getTaskById(tasks, resource.owner);
      if (owner) {
        owner.effectivePriority = Math.max(owner.effectivePriority, resource.ceiling);
      }
      for (const task of ready) {
        const canPreemptOwner = task.id !== resource.owner;
        const atOrBelowCeiling = task.basePriority <= resource.ceiling;
        if (canPreemptOwner && atOrBelowCeiling && !blocked.has(task.id)) {
          blocked.set(task.id, "blocked by priority ceiling");
        }
      }
    }

    if (topReady && previousTopReady && previousTopReady !== topReady.id) {
      const previousTopTask = getTaskById(tasks, previousTopReady);
      if (previousTopTask && previousTopTask.remaining > 0 && blocked.has(topReady.id)) {
        const reason = blocked.get(topReady.id);
        events.push(
          `[t=${time}] ${topReady.name} preempts ${previousTopTask.name} in priority order but blocks (${reason}).`
        );
      }
    }

    const runnable = ready.filter((task) => !blocked.has(task.id));
    const readyQueue = [...runnable].sort(compareByPriority).map((task) => task.id);
    const selected = highestPriority(runnable);

    if (selected && previousRunning && previousRunning !== selected.id) {
      const previousTask = getTaskById(tasks, previousRunning);
      if (previousTask && previousTask.remaining > 0) {
        events.push(
          `[t=${time}] ${selected.name} preempts ${previousTask.name} under fixed-priority scheduling.`
        );
      }
    }

    timeline.push({
      time,
      running: selected ? selected.id : "-",
      readyQueue,
      blocked: Array.from(blocked.keys()),
      blockedReasons: Object.fromEntries(blocked),
      resourceOwner: resource.owner,
    });

    for (const task of ready) {
      if (blocked.has(task.id)) task.blockedTicks += 1;
    }

    if (!selected) {
      previousRunning = null;
      previousTopReady = topReady?.id ?? null;
      continue;
    }

    const enteringCritical = wantsResource(selected) && resource.owner !== selected.id;
    if (enteringCritical && !resource.owner) {
      resource.owner = selected.id;
      events.push(`[t=${time}] ${selected.name} locks shared resource.`);
    }

    selected.executed += 1;
    selected.remaining -= 1;

    const leavingCritical =
      resource.owner === selected.id &&
      selected.criticalLength > 0 &&
      selected.executed === selected.criticalStart + selected.criticalLength;

    if (leavingCritical) {
      resource.owner = null;
      events.push(`[t=${time + 1}] ${selected.name} releases shared resource.`);
    }

    if (selected.remaining === 0) {
      selected.finishedAt = time + 1;
      events.push(`[t=${time + 1}] ${selected.name} completed.`);
    }

    previousRunning = selected.remaining > 0 ? selected.id : null;
    previousTopReady = topReady?.id ?? null;
  }

  const missedDeadlines = tasks.filter(
    (task) => task.finishedAt === null || task.finishedAt > task.deadline
  );
  const highestBasePriority = Math.max(...tasks.map((task) => task.basePriority));
  const highTask = tasks.find((task) => task.basePriority === highestBasePriority);
  const completedResponses = tasks
    .filter((task) => task.finishedAt !== null)
    .map((task) => task.finishedAt - task.release);
  const pendingResponses = tasks
    .filter((task) => task.finishedAt === null)
    .map((task) => duration - task.release);
  const worstResponse = Math.max(0, ...completedResponses, ...pendingResponses);
  const busyTicks = timeline.filter((tick) => tick.running !== "-").length;

  return {
    protocol,
    tasks,
    timeline,
    events,
    metrics: {
      blockedTicks: tasks.reduce((sum, task) => sum + task.blockedTicks, 0),
      missedDeadlines: missedDeadlines.length,
      topPriorityFinish: highTask?.finishedAt ?? null,
      worstResponse,
      hasPendingResponse: pendingResponses.length > 0,
      cpuUtilization: Math.round((busyTicks / duration) * 100),
      completedTasks: tasks.filter((task) => task.finishedAt !== null).length,
    },
  };
}

function updateTask(index, field, value) {
  const task = taskDefinitions[index];
  if (!task) return;

  if (field === "name") {
    task.name = value;
  } else if (field === "criticalStart") {
    task.criticalStart = numberOrNull(value);
  } else {
    task[field] = Number(value);
  }

  runSelected();
}

function removeTask(index) {
  if (taskDefinitions.length <= 1) {
    validationMessage.textContent = "Keep at least one task in the scenario.";
    validationMessage.classList.add("error");
    return;
  }
  taskDefinitions.splice(index, 1);
  refreshAll();
}

function renderTaskTable(tasks = getTasks()) {
  taskTableEl.innerHTML = tasks
    .map(
      (task, index) => `
        <tr>
          <td>
            <input aria-label="Task name" data-index="${index}" data-field="name" value="${task.name}" />
          </td>
          <td>
            <input type="number" min="1" max="9" aria-label="Base priority" data-index="${index}" data-field="basePriority" value="${task.basePriority}" />
          </td>
          <td>
            <input type="number" min="0" max="99" aria-label="Release time" data-index="${index}" data-field="release" value="${task.release}" />
          </td>
          <td>
            <input type="number" min="1" max="99" aria-label="Work" data-index="${index}" data-field="work" value="${task.work}" />
          </td>
          <td>
            <input type="number" min="0" max="99" aria-label="Critical section start" data-index="${index}" data-field="criticalStart" value="${task.criticalStart ?? ""}" />
          </td>
          <td>
            <input type="number" min="0" max="99" aria-label="Critical section length" data-index="${index}" data-field="criticalLength" value="${task.criticalLength}" />
          </td>
          <td>
            <input type="number" min="1" max="99" aria-label="Deadline" data-index="${index}" data-field="deadline" value="${task.deadline}" />
          </td>
          <td>
            <button type="button" class="icon-button" data-remove="${index}" aria-label="Remove ${task.name}">x</button>
          </td>
        </tr>
      `
    )
    .join("");
}

function renderTimeline(result, duration) {
  const taskRows = [...result.tasks, { id: "-", name: "Idle", className: "idle" }];
  timelineEl.innerHTML = taskRows
    .map((task) => {
      const cells = result.timeline
        .map((tick) => {
          const isRunning = tick.running === task.id;
          const isBlocked = tick.blocked.includes(task.id);
          const classNames = ["tick"];
          if (isRunning) classNames.push("run", task.className);
          if (isBlocked) classNames.push("blocked");
          if (task.id === "-" && isRunning) classNames.push("idle");
          const reason = tick.blockedReasons?.[task.id] || "running";
          return `<span class="${classNames.join(" ")}" data-time="${tick.time}" title="t=${tick.time}: ${reason}">${isRunning ? tick.time : isBlocked ? "B" : ""}</span>`;
        })
        .join("");
      return `
        <div class="track">
          <div class="track-label">${task.name}</div>
          <div class="cells" style="grid-template-columns: repeat(${duration}, minmax(28px, 1fr));">${cells}</div>
        </div>
      `;
    })
    .join("");
}

function renderEvents(result) {
  const preemptions = result.events.filter((event) => event.includes("preempts"));
  const blocking = result.events.filter(
    (event) =>
      event.includes("inherits priority") ||
      event.includes("locks shared resource") ||
      event.includes("releases shared resource")
  );

  eventSummaryEl.textContent =
    preemptions.length > 0
      ? `${preemptions.length} preemption events recorded under ${protocolLabels[result.protocol]}.`
      : `No preemptions recorded under ${protocolLabels[result.protocol]}.`;

  eventListEl.innerHTML = result.events
    .map((event) => {
      const classNames = ["event-item"];
      let label = "Release";
      if (event.includes("preempts")) {
        classNames.push("event-preempt");
        label = "Preemption";
      }
      if (event.includes("locks shared resource") || event.includes("releases shared resource")) {
        classNames.push("event-resource");
        label = event.includes("locks") ? "Lock" : "Release";
      }
      if (event.includes("inherits priority")) {
        classNames.push("event-inheritance");
        label = "Inheritance";
      }
      if (event.includes("completed")) label = "Complete";

      const match = event.match(/^\[(t=\d+)\]\s*(.*)$/);
      const time = match ? match[1] : "";
      const message = match ? match[2] : event;

      return `
        <li class="${classNames.join(" ")}">
          <span class="event-time">${time}</span>
          <div class="event-body">
            <span class="event-tag">${label}</span>
            <p>${message}</p>
          </div>
        </li>
      `;
    })
    .join("");

  if (result.events.length === 0) {
    eventListEl.innerHTML = `
      <li class="event-item event-empty">
        <span class="event-time">t=-</span>
        <div class="event-body">
          <span class="event-tag">Idle</span>
          <p>No scheduler events recorded.</p>
        </div>
      </li>
    `;
  }

  if (result.protocol === "none" && blocking.length > 0 && preemptions.length > 0) {
    eventSummaryEl.textContent += " Baseline preemption is active, but resource contention can still delay a higher-priority task.";
  }
}

function renderMetrics(result) {
  document.querySelector("#blockedTicks").textContent = result.metrics.blockedTicks;
  document.querySelector("#missedDeadlines").textContent = result.metrics.missedDeadlines;
  document.querySelector("#topPriorityFinish").textContent =
    result.metrics.topPriorityFinish === null
      ? "not done"
      : `t=${result.metrics.topPriorityFinish}`;
  document.querySelector("#worstResponse").textContent = result.metrics.hasPendingResponse
    ? `>= ${result.metrics.worstResponse} ticks`
    : `${result.metrics.worstResponse} ticks`;
  document.querySelector("#cpuUtilization").textContent = `${result.metrics.cpuUtilization}%`;
  document.querySelector("#activeProtocol").textContent = protocolLabels[result.protocol];
}

function renderComparison(duration, tasks = getTasks()) {
  const results = protocols.map((protocol) => simulate(protocol, duration, tasks));
  const maxBlocked = Math.max(...results.map((result) => result.metrics.blockedTicks), 1);
  const best = [...results].sort((left, right) => {
    const leftFinish = left.metrics.topPriorityFinish ?? Number.POSITIVE_INFINITY;
    const rightFinish = right.metrics.topPriorityFinish ?? Number.POSITIVE_INFINITY;
    return (
      left.metrics.missedDeadlines - right.metrics.missedDeadlines ||
      leftFinish - rightFinish ||
      left.metrics.blockedTicks - right.metrics.blockedTicks
    );
  })[0];
  const overload = best.metrics.missedDeadlines > 0;

  comparisonEl.innerHTML =
    `
      <article class="comparison-note">
        <strong>Best protocol: ${protocolLabels[best.protocol]}</strong>
        <span>${tasks.length} fixed-priority tasks compared over ${duration} ticks${
          overload ? ". Missed deadlines mean the current task set is overloaded or deadlines are too tight." : "."
        }</span>
      </article>
    ` +
    results
      .map((result) => {
      const blockedScore = 100 - (result.metrics.blockedTicks / maxBlocked) * 75;
      const width = Math.max(8, Math.round(blockedScore));
      const status =
        result.protocol === best.protocol
          ? "Best"
          : result.metrics.missedDeadlines > best.metrics.missedDeadlines
            ? "Deadline miss"
            : "More blocking";
      return `
        <article class="comparison-card ${
          result.protocol === best.protocol ? "best-card" : ""
        }">
          <div class="comparison-title">
            <strong>${protocolLabels[result.protocol]}</strong>
            <em>${status}</em>
          </div>
          <span>Top priority finishes: ${
            result.metrics.topPriorityFinish === null
              ? "not completed"
              : `t=${result.metrics.topPriorityFinish}`
          }</span>
          <div class="bar"><span style="width: ${width}%"></span></div>
          <span>${result.metrics.blockedTicks} blocked ticks, ${
            result.metrics.missedDeadlines
          } missed deadlines, ${result.metrics.cpuUtilization}% CPU</span>
        </article>
      `;
    })
    .join("");
}

function compareAll() {
  renderComparison(Number(durationInput.value), getTasks());
  setStatus("Comparison updated for all protocols.");
  comparePanel.classList.remove("is-highlighted");
  window.requestAnimationFrame(() => comparePanel.classList.add("is-highlighted"));
  comparePanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function csvEscape(value) {
  return `"${String(value).replaceAll('"', '""')}"`;
}

function exportCsv() {
  if (!lastResult) {
    setStatus("Run the simulation before exporting.");
    return;
  }

  const rows = [
    ["time", "running", "blocked_tasks", "resource_owner"],
    ...lastResult.timeline.map((tick) => [
      tick.time,
      tick.running,
      tick.blocked.join(" "),
      tick.resourceOwner || "",
    ]),
    [],
    ["task", "priority", "release", "work", "critical_start", "critical_length", "deadline", "finish", "blocked_ticks"],
    ...lastResult.tasks.map((task) => [
      task.name,
      task.basePriority,
      task.release,
      task.work,
      task.criticalStart ?? "",
      task.criticalLength,
      task.deadline,
      task.finishedAt ?? "",
      task.blockedTicks,
    ]),
  ];

  const csv = rows.map((row) => row.map(csvEscape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `fixed-priority-${lastResult.protocol}.csv`;
  link.style.display = "none";
  document.body.appendChild(link);
  setStatus(`CSV export started: ${link.download}`);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function runSelected(source = "auto") {
  const duration = Number(durationInput.value);
  const tasks = getTasks();
  const errors = validateTasks(tasks);
  durationValue.textContent = `${duration} ticks`;
  validationMessage.textContent =
    errors.length > 0 ? errors[0] : "Changes update the simulator instantly";
  validationMessage.classList.toggle("error", errors.length > 0);

  lastResult = simulate(protocolSelect.value, duration, tasks);
  renderTimeline(lastResult, duration);
  renderEvents(lastResult);
  renderMetrics(lastResult);
  renderComparison(duration, tasks);

  if (source === "manual") {
    setStatus(`Simulation updated for ${protocolLabels[lastResult.protocol]} at ${duration} ticks.`);
    flashSimulationResults();
  }
}

function refreshAll() {
  const cleanTasks = getTasks();
  taskDefinitions = cleanTasks.map(({ className, ...task }) => task);
  renderTaskTable(cleanTasks);
  runSelected();
}

taskTableEl.addEventListener("input", (event) => {
  const target = event.target;
  if (!target.matches("input")) return;
  updateTask(Number(target.dataset.index), target.dataset.field, target.value);
});

taskTableEl.addEventListener("change", () => refreshAll());

taskTableEl.addEventListener("click", (event) => {
  const target = event.target;
  if (!target.matches("[data-remove]")) return;
  removeTask(Number(target.dataset.remove));
});

runBtn.addEventListener("click", () => runSelected("manual"));
compareBtn.addEventListener("click", compareAll);
liveBtn.addEventListener("click", toggleLiveSimulation);
addTaskBtn.addEventListener("click", () => {
  const next = taskDefinitions.length + 1;
  const newIndex = taskDefinitions.length;
  taskDefinitions.push({
    id: `T${next}`,
    name: `Task ${next}`,
    basePriority: 1,
    release: 0,
    work: 4,
    criticalStart: null,
    criticalLength: 0,
    deadline: 12,
  });
  refreshAll();
  setStatus(`Task ${next} added.`);
  validationMessage.textContent = `Task ${next} added. Edit its values below.`;
  validationMessage.classList.remove("error");
  const newTaskName = taskTableEl.querySelector(
    `input[data-index="${newIndex}"][data-field="name"]`
  );
  newTaskName?.scrollIntoView({ behavior: "smooth", block: "center" });
  newTaskName?.focus();
  newTaskName?.select();
});
resetBtn.addEventListener("click", () => {
  taskDefinitions = structuredClone(defaultTasks);
  protocolSelect.value = "none";
  durationInput.value = "20";
  refreshAll();
  setStatus("Scenario reset to the default fixed-priority example.");
  validationMessage.textContent = "Default scenario restored.";
  validationMessage.classList.remove("error");
});
loginForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (username === "Group123@" && password === "lpu123@") {
    sessionStorage.setItem("priorityLabLoggedIn", "true");
    setStatus("Logged in successfully.");
    showApp();
    return;
  }

  showLogin("Invalid username or password.", true);
});

logoutBtn.addEventListener("click", () => {
  stopLiveSimulation("");
  sessionStorage.removeItem("priorityLabLoggedIn");
  showLogin("");
});

exportBtn.addEventListener("click", exportCsv);
durationInput.addEventListener("input", runSelected);
protocolSelect.addEventListener("change", runSelected);
baselineBtn.addEventListener("click", () => {
  stopLiveSimulation("");
  protocolSelect.value = "none";
  runSelected("manual");
  setStatus("Baseline fixed-priority scheduler loaded.");
});

if (sessionStorage.getItem("priorityLabLoggedIn") === "true") {
  showApp();
} else {
  showLogin();
}
