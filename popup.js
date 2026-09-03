const listEl = document.getElementById("rules-list");
const patternInput = document.getElementById("pattern-input");
const filterInput = document.getElementById("filter-input");
const addRuleBtn = document.getElementById("add-rule-btn");

async function getRules() {
  const { rules = [] } = await chrome.storage.local.get("rules");
  return rules;
}

async function setRules(rules) {
  await chrome.storage.local.set({ rules });
}

function makeRuleId() {
  return crypto.randomUUID();
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[c]);
}

async function render() {
  const rules = await getRules();

  if (rules.length === 0) {
    listEl.innerHTML = `<p class="empty-state">No sites configured yet. Add one below.</p>`;
    return;
  }

  listEl.innerHTML = "";
  for (const rule of rules) {
    const card = document.createElement("div");
    card.className = "rule-card";
    card.innerHTML = `
      <div class="rule-card__top">
        <span class="rule-card__pattern">${escapeHtml(rule.pattern)}</span>
        <label style="display:flex;align-items:center;gap:4px;font-size:11px;">
          <input type="checkbox" data-action="toggle" ${rule.enabled ? "checked" : ""} />
          enabled
        </label>
      </div>
      <div class="rule-card__meta">
        filter: <strong>${rule.pathFilter ? escapeHtml(rule.pathFilter) : "same origin"}</strong>
      </div>
      <div class="rule-card__actions">
        <button data-action="delete" class="danger">Delete</button>
      </div>
    `;

    card.querySelector('[data-action="toggle"]').addEventListener("change", async (e) => {
      rule.enabled = e.target.checked;
      const all = await getRules();
      const idx = all.findIndex((r) => r.id === rule.id);
      all[idx] = rule;
      await setRules(all);
    });

    card.querySelector('[data-action="delete"]').addEventListener("click", async () => {
      const all = await getRules();
      await setRules(all.filter((r) => r.id !== rule.id));
      render();
    });

    listEl.appendChild(card);
  }
}

addRuleBtn.addEventListener("click", async () => {
  const pattern = patternInput.value.trim();
  if (!pattern) {
    patternInput.focus();
    return;
  }
  const pathFilter = filterInput.value.trim();

  const rule = { id: makeRuleId(), pattern, pathFilter, enabled: true };
  const all = await getRules();
  all.push(rule);
  await setRules(all);

  patternInput.value = "";
  filterInput.value = "";
  render();
});

render();
