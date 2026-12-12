/* Admin wireframe — standard-field conditions, question builder, live preview. */
(function () {
  "use strict";

  var esc = SPWF.esc;
  var icon = SPWF.icon;

  var cfg = SPWF.load();
  var root = document.getElementById("modalRoot");
  var bodyEl = document.body;

  var state = {
    previewAge: 17,
    previewValues: { country: "AE" },
    previewAnswers: {},
    editing: null,
    editingIndex: -1,
    fieldCondKey: null,
    fieldCond: null,
    modalError: ""
  };

  var COUNTRIES = [
    ["AE", "United Arab Emirates"],
    ["SA", "Saudi Arabia"],
    ["EG", "Egypt"],
    ["JO", "Jordan"],
    ["QA", "Qatar"],
    ["KW", "Kuwait"]
  ];

  var TYPE_OPTIONS = [
    ["text", "Short text"],
    ["textarea", "Long text"],
    ["number", "Number"],
    ["date", "Date"],
    ["url", "URL"],
    ["radio", "Single choice"],
    ["multiple_choice", "Multiple choice"],
    ["file", "File upload"]
  ];

  function saveCfg() {
    SPWF.save(cfg);
  }

  function fieldByKey(key) {
    return (cfg.fields || []).filter(function (f) { return f.key === key; })[0] || null;
  }

  function questionById(id) {
    return (cfg.questions || []).filter(function (q) { return q.id === id; })[0] || null;
  }

  function uid() {
    return "q_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  }

  function pad(n) {
    return n < 10 ? "0" + n : String(n);
  }

  /* ── standard fields list ─────────────────────────────── */

  function renderFields() {
    var list = document.getElementById("fieldList");
    document.getElementById("fieldCount").textContent = cfg.fields.length + " fields";

    list.innerHTML = cfg.fields
      .map(function (f, i) {
        var cond = f.condition && f.condition.rules && f.condition.rules.length
          ? SPWF.describeCondition(f.condition, cfg)
          : "";
        var condHtml = f.locked
          ? ""
          : cond
            ? '<button type="button" class="cond-chip" data-field-cond="' + esc(f.key) + '">' +
              icon("sliders", "icon-sm") + esc(cond) + "</button>"
            : '<button type="button" class="cond-add" data-field-cond="' + esc(f.key) + '">+ Condition</button>';

        return (
          '<div class="list-row">' +
          '<span class="index-num">' + pad(i + 1) + "</span>" +
          '<div class="list-main">' +
          '<div class="list-title">' + esc(f.label) +
          (f.locked ? ' <span class="chip">Core</span>' : "") + "</div>" +
          '<div class="list-meta">' +
          (f.section ? '<span class="chip">' + esc(f.section) + "</span>" : "") +
          condHtml +
          "</div></div>" +
          '<div class="list-controls">' +
          '<label class="check' + (f.locked ? " is-locked" : "") + '">' +
          '<input type="checkbox" data-field-toggle="' + esc(f.key) + '" data-flag="enabled" ' +
          (f.enabled !== false ? "checked" : "") + (f.locked ? " disabled" : "") + ">Visible</label>" +
          '<label class="check' + (f.locked || f.enabled === false ? " is-locked" : "") + '">' +
          '<input type="checkbox" data-field-toggle="' + esc(f.key) + '" data-flag="required" ' +
          (f.required ? "checked" : "") + (f.locked || f.enabled === false ? " disabled" : "") + ">" +
          '<span class="' + (f.required ? "mandatory-on" : "") + '">Mandatory</span></label>' +
          "</div></div>"
        );
      })
      .join("");

    list.querySelectorAll("[data-field-toggle]").forEach(function (input) {
      input.addEventListener("change", function () {
        var f = fieldByKey(input.getAttribute("data-field-toggle"));
        if (!f) return;
        var flag = input.getAttribute("data-flag");
        if (flag === "enabled") {
          f.enabled = input.checked;
          if (!input.checked) f.required = false;
        } else {
          f.required = input.checked;
        }
        saveCfg();
        renderFields();
        renderPreview();
      });
    });

    list.querySelectorAll("[data-field-cond]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openFieldCondition(btn.getAttribute("data-field-cond"));
      });
    });
  }

  /* ── questions list ───────────────────────────────────── */

  function renderQuestions() {
    var list = document.getElementById("questionList");
    list.innerHTML = cfg.questions
      .map(function (q, i) {
        var cond = q.condition && q.condition.rules && q.condition.rules.length
          ? SPWF.describeCondition(q.condition, cfg)
          : "";
        var action = SPWF.matcherFor(q);
        var isVisible = q.enabled !== false;

        return (
          '<div class="list-row">' +
          '<div class="order-col">' +
          '<button type="button" class="icon-btn" title="Move up" data-q-up="' + i + '"' + (i === 0 ? " disabled" : "") + ">" +
          icon("arrowUp", "icon-sm") + "</button>" +
          '<span class="index-num">' + (i + 1) + "</span>" +
          '<button type="button" class="icon-btn" title="Move down" data-q-down="' + i + '"' +
          (i === cfg.questions.length - 1 ? " disabled" : "") + ">" + icon("arrowDown", "icon-sm") + "</button>" +
          "</div>" +
          '<div class="list-main">' +
          '<div class="list-title">' + esc(q.text) + "</div>" +
          '<div class="list-meta">' +
          '<span class="chip">' + esc(SPWF.typeLabel(q.type)) + "</span>" +
          (action ? '<span class="chip chip-purple">Creates Intern request</span>' : "") +
          (cond
            ? '<button type="button" class="cond-chip" data-q-cond="' + esc(q.id) + '">' +
              icon("sliders", "icon-sm") + esc(cond) + "</button>"
            : "") +
          (!isVisible ? '<span class="chip">Hidden</span>' : "") +
          "</div></div>" +
          '<div class="list-controls">' +
          '<label class="check"><input type="checkbox" data-q-toggle="' + esc(q.id) + '" data-flag="enabled" ' +
          (isVisible ? "checked" : "") + ">Visible</label>" +
          '<label class="check' + (!isVisible ? " is-locked" : "") + '">' +
          '<input type="checkbox" data-q-toggle="' + esc(q.id) + '" data-flag="required" ' +
          (q.required ? "checked" : "") + (!isVisible ? " disabled" : "") + ">" +
          '<span class="' + (q.required ? "mandatory-on" : "") + '">Mandatory</span></label>' +
          '<button type="button" class="icon-btn" title="Edit question" data-q-edit="' + esc(q.id) + '">' +
          icon("pencil") + "</button>" +
          '<button type="button" class="icon-btn rose" title="Delete question" data-q-del="' + esc(q.id) + '">' +
          icon("trash") + "</button>" +
          "</div></div>"
        );
      })
      .join("");

    list.querySelectorAll("[data-q-up]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        moveQuestion(Number(btn.getAttribute("data-q-up")), -1);
      });
    });
    list.querySelectorAll("[data-q-down]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        moveQuestion(Number(btn.getAttribute("data-q-down")), 1);
      });
    });
    list.querySelectorAll("[data-q-toggle]").forEach(function (input) {
      input.addEventListener("change", function () {
        var q = questionById(input.getAttribute("data-q-toggle"));
        if (!q) return;
        if (input.getAttribute("data-flag") === "enabled") {
          q.enabled = input.checked;
          if (!input.checked) q.required = false;
        } else {
          q.required = input.checked;
        }
        saveCfg();
        renderQuestions();
        renderPreview();
      });
    });
    list.querySelectorAll("[data-q-edit]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        openQuestionModal(btn.getAttribute("data-q-edit"));
      });
    });
    list.querySelectorAll("[data-q-del]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        if (!window.confirm("Delete this question?")) return;
        var id = btn.getAttribute("data-q-del");
        cfg.questions = cfg.questions.filter(function (q) { return q.id !== id; });
        saveCfg();
        renderQuestions();
        renderPreview();
        SPWF.toast("Question deleted");
      });
    });
  }

  function moveQuestion(index, dir) {
    var target = index + dir;
    if (target < 0 || target >= cfg.questions.length) return;
    var moved = cfg.questions.splice(index, 1)[0];
    cfg.questions.splice(target, 0, moved);
    saveCfg();
    renderQuestions();
    renderPreview();
  }

  /* ── live preview ─────────────────────────────────────── */

  function previewCtx() {
    return { age: state.previewAge, values: state.previewValues, answers: state.previewAnswers };
  }

  function previewField(f) {
    var value = state.previewValues[f.key] || "";
    var label = esc(f.label) + (f.required ? '<span class="req">*</span>' : "");

    if (f.key === "date_of_birth") {
      label += '<span class="age-pill">Age <strong>' + state.previewAge + "</strong></span>";
      return (
        '<div class="field"><label class="label">' + label + "</label>" +
        '<input class="input" readonly value="' + esc(SPWF.dobForAge(state.previewAge)) + '"></div>'
      );
    }
    if (f.key === "country") {
      return (
        '<div class="field"><label class="label">' + label + "</label>" +
        '<select class="select" data-preview-field="country">' +
        '<option value="">Select country</option>' +
        COUNTRIES.map(function (c) {
          return '<option value="' + c[0] + '"' + (value === c[0] ? " selected" : "") + ">" + esc(c[1]) + "</option>";
        }).join("") +
        "</select></div>"
      );
    }
    var type = f.type === "password" ? "password" : f.type === "email" ? "email" : f.type === "tel" ? "tel" : "text";
    return (
      '<div class="field"><label class="label">' + label + "</label>" +
      '<input class="input" type="' + type + '" data-preview-field="' + esc(f.key) + '" ' +
      'value="' + esc(value) + '" placeholder="' + esc(f.label) + '"></div>'
    );
  }

  function renderPreview() {
    var body = document.getElementById("previewBody");
    if (!body) return;
    var live = SPWF.resolve(cfg, previewCtx());
    var fields = live.fields;
    var questions = live.questions;

    document.getElementById("visibleCount").textContent =
      fields.length + " fields · " + questions.length + " questions";
    document.getElementById("previewAgeChip").textContent = "Age " + state.previewAge;
    document.getElementById("previewAge").value = state.previewAge;

    var sections = [];
    var bySection = {};
    fields.forEach(function (f) {
      var section = f.section || "Details";
      if (!bySection[section]) {
        bySection[section] = [];
        sections.push(section);
      }
      bySection[section].push(f);
    });

    var fieldsHtml = sections
      .map(function (section) {
        return (
          '<div class="preview-section">' +
          '<div class="preview-section-title">' + esc(section) + "</div>" +
          bySection[section].map(previewField).join("") +
          "</div>"
        );
      })
      .join("");

    var questionsHtml = questions.length
      ? '<div class="preview-section"><div class="preview-section-title">Additional details</div>' +
        questions
          .map(function (q) {
            return SPWF.questionFieldHTML(q, state.previewAnswers[q.id], {
              attr: 'data-preview-answer="' + esc(q.id) + '"',
              fileAttr: 'data-preview-file="' + esc(q.id) + '"'
            });
          })
          .join("") +
        "</div>"
      : '<div class="preview-section"><div class="preview-section-title">Additional details</div>' +
        '<div class="empty-note">No questions visible at this age and answer set.</div></div>';

    body.innerHTML =
      '<div class="preview-form-title">Student signup</div>' +
      '<div class="preview-meta">' +
      '<span class="chip">Create account</span><span class="chip num">Age ' + state.previewAge + "</span></div>" +
      fieldsHtml +
      questionsHtml;

    document.getElementById("previewResult").textContent = "";
    document.getElementById("previewResult").className = "preview-result";
    bindPreview(body);
    document.querySelectorAll("#ageQuick [data-age]").forEach(function (btn) {
      btn.classList.toggle("active", Number(btn.getAttribute("data-age")) === state.previewAge);
    });
  }

  function bindPreview(body) {
    body.querySelectorAll("[data-preview-field]").forEach(function (el) {
      var key = el.getAttribute("data-preview-field");
      var handler = function () {
        state.previewValues[key] = el.value;
        if (key === "country") renderPreview();
      };
      el.addEventListener("input", handler);
      el.addEventListener("change", handler);
    });

    body.querySelectorAll("[data-preview-answer]").forEach(function (el) {
      var id = el.getAttribute("data-preview-answer");
      var q = questionById(id);
      if (!q) return;
      el.addEventListener("input", function () {
        applyPreviewAnswer(q, el);
      });
      el.addEventListener("change", function () {
        applyPreviewAnswer(q, el);
        if (q.type !== "text" && q.type !== "textarea" && q.type !== "number" && q.type !== "url") {
          renderPreview();
        }
      });
    });

    body.querySelectorAll("[data-preview-file]").forEach(function (el) {
      el.addEventListener("change", function () {
        var id = el.getAttribute("data-preview-file");
        state.previewAnswers[id] = el.files && el.files[0] ? { name: el.files[0].name } : null;
        renderPreview();
      });
    });

    body.querySelectorAll("[data-template]").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        var q = questionById(btn.getAttribute("data-template"));
        var template = q && q.config && q.config.template;
        SPWF.toast("Template download: " + ((template && template.filename) || "consent-template.pdf") + " (wireframe)");
      });
    });
  }

  function applyPreviewAnswer(q, el) {
    if (q.type === "multiple_choice") {
      var body = document.getElementById("previewBody");
      state.previewAnswers[q.id] = [].slice
        .call(body.querySelectorAll('input[name="q_' + q.id + '"]'))
        .filter(function (i) { return i.checked; })
        .map(function (i) { return i.value; });
    } else if (q.type === "radio") {
      if (el.checked) state.previewAnswers[q.id] = el.value;
    } else {
      state.previewAnswers[q.id] = el.value;
    }
  }

  function previewSubmit() {
    var live = SPWF.resolve(cfg, previewCtx());
    var missing = [];
    live.questions.forEach(function (q) {
      if (q.required && !SPWF.isPresent(live.answers[q.id])) missing.push(q.text);
    });
    var result = document.getElementById("previewResult");
    if (missing.length) {
      result.className = "preview-result bad";
      result.textContent = missing.length + " required question(s) unanswered";
      return;
    }
    var action = null;
    live.questions.forEach(function (q) {
      var m = SPWF.matcherFor(q);
      if (m && String(live.answers[q.id] || "") === String(m.when_value)) action = m;
    });
    result.className = "preview-result ok";
    result.textContent = action ? "Ready — pending Intern request would be created" : "Ready to submit";
  }

  /* ── question modal ───────────────────────────────────── */

  function openQuestionModal(id) {
    state.modalError = "";
    if (id) {
      state.editingIndex = cfg.questions.findIndex(function (q) { return q.id === id; });
      state.editing = SPWF.clone(cfg.questions[state.editingIndex]);
    } else {
      state.editingIndex = -1;
      state.editing = {
        id: null,
        text: "",
        type: "text",
        required: false,
        enabled: true,
        options: [""],
        config: {},
        condition: null
      };
    }
    renderQuestionModal();
  }

  function closeModal() {
    root.innerHTML = "";
    state.editing = null;
    state.editingIndex = -1;
    state.fieldCondKey = null;
    state.fieldCond = null;
    state.modalError = "";
  }

  function isOptionType(type) {
    return type === "radio" || type === "multiple_choice";
  }

  function renderQuestionModal() {
    var d = state.editing;
    if (!d) return;
    var optionsType = isOptionType(d.type);
    var action = d.config && d.config.action;

    root.innerHTML =
      '<div class="modal-backdrop" id="qBackdrop">' +
      '<div class="modal" role="dialog" aria-modal="true" aria-label="Question editor">' +
      '<div class="modal-head"><h2 class="modal-title">' + (d.id ? "Edit question" : "New question") + "</h2>" +
      '<button type="button" class="icon-btn" data-close-modal="1" title="Close">' + icon("x") + "</button></div>" +
      '<div class="modal-body">' +
      '<div class="field"><label class="label" for="qText">Question text</label>' +
      '<textarea id="qText" class="textarea" rows="2" placeholder="Question shown to the student">' + esc(d.text) + "</textarea></div>" +
      '<div class="form-grid">' +
      '<div class="field"><label class="label" for="qType">Answer type</label>' +
      '<select id="qType" class="select">' +
      TYPE_OPTIONS.map(function (t) {
        return '<option value="' + t[0] + '"' + (d.type === t[0] ? " selected" : "") + ">" + esc(t[1]) + "</option>";
      }).join("") +
      "</select></div>" +
      '<div class="field"><span class="label">Settings</span>' +
      '<div style="display:flex;gap:16px;flex-wrap:wrap;padding-top:9px">' +
      '<label class="check"><input type="checkbox" id="qRequired"' + (d.required ? " checked" : "") + ">Mandatory</label>" +
      '<label class="check"><input type="checkbox" id="qEnabled"' + (d.enabled !== false ? " checked" : "") + ">Visible</label>" +
      "</div></div></div>" +
      (state.modalError
        ? '<div class="error-box">' + icon("alert", "icon-sm") + "<span>" + esc(state.modalError) + "</span></div>"
        : "") +
      (optionsType ? optionsBlock(d) : "") +
      (d.type === "file" ? fileBlock(d) : "") +
      (optionsType ? actionBlock(d, action) : "") +
      '<div class="block"><div class="block-head"><span class="block-title">Display condition</span>' +
      '<span class="chip">' + (d.condition && d.condition.rules.length ? "Conditional" : "Always shown") + "</span></div>" +
      '<div id="qCondBuilder"></div></div>' +
      "</div>" +
      '<div class="modal-foot">' +
      '<button type="button" class="btn btn-outline" data-close-modal="1">Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="qSave">Save question</button>' +
      "</div></div></div>";

    bindQuestionModal();
    mountBuilder(
      document.getElementById("qCondBuilder"),
      function () {
        return state.editing.condition || { match: "all", rules: [] };
      },
      function (cond) {
        state.editing.condition = cond;
      },
      "question"
    );
  }

  function optionsBlock(d) {
    return (
      '<div class="block"><div class="block-head"><span class="block-title">Options</span>' +
      '<button type="button" class="link-btn" data-opt-add="1">+ Add option</button></div>' +
      (d.options || [])
        .map(function (opt, i) {
          return (
            '<div class="option-row"><input class="input" data-opt-index="' + i + '" value="' + esc(opt) + '" placeholder="Option ' + (i + 1) + '">' +
            '<button type="button" class="icon-btn rose" data-opt-remove="' + i + '" title="Remove option">' + icon("x", "icon-sm") + "</button></div>"
          );
        })
        .join("") +
      "</div>"
    );
  }

  function fileBlock(d) {
    var conf = d.config || {};
    var accept = Array.isArray(conf.accept) ? conf.accept.join(", ") : ".pdf, .jpg, .png";
    var template = conf.template && conf.template.filename ? conf.template.filename : "";
    return (
      '<div class="block"><div class="block-head"><span class="block-title">File settings</span>' +
      '<span class="chip">' + (template ? "Template attached" : "No template") + "</span></div>" +
      '<div class="form-grid">' +
      '<div class="field"><label class="label" for="fileAccept">Accepted formats</label>' +
      '<input class="input" id="fileAccept" value="' + esc(accept) + '" placeholder=".pdf, .jpg, .png"></div>' +
      '<div class="field"><label class="label" for="fileMax">Max file size (MB)</label>' +
      '<input class="input" id="fileMax" type="number" min="1" max="50" value="' + esc(conf.max_mb || 10) + '"></div>' +
      "</div>" +
      '<div class="field"><span class="label">Consent template</span>' +
      '<div class="file-row">' +
      '<button type="button" class="btn btn-outline btn-sm" id="templatePick">' + icon("upload", "icon-sm") +
      (template ? "Replace template" : "Upload template") + "</button>" +
      (template
        ? '<span class="chip chip-green">' + icon("file", "icon-sm") + esc(template) + "</span>" +
          '<button type="button" class="icon-btn rose" id="templateRemove" title="Remove template">' + icon("x", "icon-sm") + "</button>"
        : "") +
      '<input type="file" id="templateFile" hidden>' +
      "</div></div></div>"
    );
  }

  function actionBlock(d, action) {
    var options = (d.options || []).map(function (o) { return String(o).trim(); }).filter(Boolean);
    return (
      '<div class="block"><div class="block-head"><span class="block-title">Application action</span></div>' +
      '<label class="check"><input type="checkbox" id="actionToggle"' + (action ? " checked" : "") +
      ">Create an Intern application when answered</label>" +
      (action
        ? '<div class="form-grid" style="margin-top:12px">' +
          '<div class="field"><label class="label" for="actionValue">When the answer is</label><select class="select" id="actionValue">' +
          (options.length
            ? options.map(function (o) {
                return '<option value="' + esc(o) + '"' + (action.when_value === o ? " selected" : "") + ">" + esc(o) + "</option>";
              }).join("")
            : '<option value="">Add options first</option>') +
          "</select></div>" +
          '<div class="field"><span class="label">Target</span><div style="padding-top:9px"><span class="chip chip-purple">Intern role request</span></div></div>' +
          "</div>"
        : "") +
      "</div>"
    );
  }

  function bindQuestionModal() {
    var d = state.editing;
    if (!d) return;

    root.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", closeModal);
    });
    var backdrop = document.getElementById("qBackdrop");
    if (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) closeModal();
      });
    }

    document.getElementById("qText").addEventListener("input", function (e) {
      d.text = e.target.value;
    });
    document.getElementById("qType").addEventListener("change", function (e) {
      d.type = e.target.value;
      renderQuestionModal();
    });
    document.getElementById("qRequired").addEventListener("change", function (e) {
      d.required = e.target.checked;
    });
    document.getElementById("qEnabled").addEventListener("change", function (e) {
      d.enabled = e.target.checked;
      if (!e.target.checked) d.required = false;
    });

    var addOpt = root.querySelector("[data-opt-add]");
    if (addOpt) {
      addOpt.addEventListener("click", function () {
        d.options = d.options || [];
        d.options.push("");
        renderQuestionModal();
      });
    }
    root.querySelectorAll("[data-opt-index]").forEach(function (input) {
      input.addEventListener("input", function () {
        d.options[Number(input.getAttribute("data-opt-index"))] = input.value;
      });
    });
    root.querySelectorAll("[data-opt-remove]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        d.options.splice(Number(btn.getAttribute("data-opt-remove")), 1);
        if (!d.options.length) d.options.push("");
        if (d.config.action) {
          var options = d.options.map(function (o) { return o.trim(); }).filter(Boolean);
          if (options.indexOf(d.config.action.when_value) === -1) {
            d.config.action.when_value = options[0] || "";
          }
        }
        renderQuestionModal();
      });
    });

    var fileAccept = document.getElementById("fileAccept");
    if (fileAccept) {
      fileAccept.addEventListener("input", function () {
        d.config = d.config || {};
        d.config.accept = fileAccept.value
          .split(",")
          .map(function (s) { return s.trim(); })
          .filter(Boolean);
      });
    }
    var fileMax = document.getElementById("fileMax");
    if (fileMax) {
      fileMax.addEventListener("input", function () {
        d.config = d.config || {};
        d.config.max_mb = Number(fileMax.value) || 10;
      });
    }
    var templatePick = document.getElementById("templatePick");
    if (templatePick) {
      templatePick.addEventListener("click", function () {
        document.getElementById("templateFile").click();
      });
      document.getElementById("templateFile").addEventListener("change", function (e) {
        if (e.target.files && e.target.files[0]) {
          d.config = d.config || {};
          d.config.template = { filename: e.target.files[0].name };
          renderQuestionModal();
        }
      });
    }
    var templateRemove = document.getElementById("templateRemove");
    if (templateRemove) {
      templateRemove.addEventListener("click", function () {
        if (d.config) d.config.template = null;
        renderQuestionModal();
      });
    }

    var actionToggle = document.getElementById("actionToggle");
    if (actionToggle) {
      actionToggle.addEventListener("change", function () {
        d.config = d.config || {};
        if (actionToggle.checked) {
          var options = (d.options || []).map(function (o) { return o.trim(); }).filter(Boolean);
          d.config.action = { role_request: "intern", when_value: options[0] || "Yes" };
        } else {
          delete d.config.action;
        }
        renderQuestionModal();
      });
    }
    var actionValue = document.getElementById("actionValue");
    if (actionValue) {
      actionValue.addEventListener("change", function () {
        if (d.config && d.config.action) d.config.action.when_value = actionValue.value;
      });
    }

    document.getElementById("qSave").addEventListener("click", saveQuestion);
  }

  function conditionRulesValid(cond) {
    if (!cond || !cond.rules || !cond.rules.length) return true;
    return cond.rules.every(function (r) {
      if (!r || !r.source) return false;
      if (r.source === "age") return r.value !== "" && r.value !== null && !isNaN(Number(r.value));
      if (!r.key) return false;
      if (r.op === "answered" || r.op === "not_answered") return true;
      return r.value !== "" && r.value !== null && r.value !== undefined;
    });
  }

  function saveQuestion() {
    var d = state.editing;
    if (!d) return;
    var text = String(d.text || "").trim();
    if (!text) {
      state.modalError = "Add the question text.";
      renderQuestionModal();
      return;
    }
    var optionsType = isOptionType(d.type);
    var options = (d.options || []).map(function (o) { return String(o).trim(); }).filter(Boolean);
    if (optionsType && !options.length) {
      state.modalError = "Add at least one option.";
      renderQuestionModal();
      return;
    }
    if (!conditionRulesValid(d.condition)) {
      state.modalError = "Complete every condition rule before saving.";
      renderQuestionModal();
      return;
    }

    var config = {};
    if (d.type === "file") {
      var accept = d.config && Array.isArray(d.config.accept) ? d.config.accept.filter(Boolean) : [];
      config = {
        accept: accept.length ? accept : [".pdf"],
        max_mb: d.config && d.config.max_mb ? d.config.max_mb : 10,
        template: d.config && d.config.template && d.config.template.filename ? d.config.template : null
      };
    }
    if (optionsType && d.config && d.config.action) {
      config.action = {
        role_request: "intern",
        when_value: options.indexOf(d.config.action.when_value) !== -1 ? d.config.action.when_value : options[0]
      };
    }

    var saved = {
      id: d.id || uid(),
      text: text,
      type: d.type,
      required: !!d.required,
      enabled: d.enabled !== false,
      options: optionsType ? options : [],
      config: config,
      condition: d.condition && d.condition.rules && d.condition.rules.length ? d.condition : null
    };

    if (state.editingIndex >= 0) {
      cfg.questions[state.editingIndex] = saved;
    } else {
      cfg.questions.push(saved);
    }
    saveCfg();
    closeModal();
    renderQuestions();
    renderPreview();
    SPWF.toast("Question saved");
  }

  /* ── field condition modal ────────────────────────────── */

  function openFieldCondition(key) {
    var field = fieldByKey(key);
    if (!field || field.locked) return;
    state.fieldCondKey = key;
    state.fieldCond = field.condition ? SPWF.clone(field.condition) : { match: "all", rules: [] };
    state.modalError = "";
    renderFieldConditionModal();
  }

  function renderFieldConditionModal() {
    var field = fieldByKey(state.fieldCondKey);
    if (!field) return;

    root.innerHTML =
      '<div class="modal-backdrop" id="fBackdrop">' +
      '<div class="modal modal-sm" role="dialog" aria-modal="true" aria-label="Field condition">' +
      '<div class="modal-head"><h2 class="modal-title">Condition · ' + esc(field.label) + "</h2>" +
      '<button type="button" class="icon-btn" data-close-modal="1" title="Close">' + icon("x") + "</button></div>" +
      '<div class="modal-body"><div class="block" style="background:var(--surface)"><div id="fCondBuilder"></div></div></div>' +
      '<div class="modal-foot"><button type="button" class="btn btn-outline" data-close-modal="1">Cancel</button>' +
      '<button type="button" class="btn btn-primary" id="fSave">Save condition</button></div>' +
      "</div></div>";

    root.querySelectorAll("[data-close-modal]").forEach(function (btn) {
      btn.addEventListener("click", closeModal);
    });
    var backdrop = document.getElementById("fBackdrop");
    if (backdrop) {
      backdrop.addEventListener("click", function (e) {
        if (e.target === backdrop) closeModal();
      });
    }
    document.getElementById("fSave").addEventListener("click", function () {
      if (!conditionRulesValid(state.fieldCond)) {
        SPWF.toast("Complete every condition rule before saving");
        return;
      }
      var f = fieldByKey(state.fieldCondKey);
      f.condition = state.fieldCond && state.fieldCond.rules && state.fieldCond.rules.length ? state.fieldCond : null;
      saveCfg();
      closeModal();
      renderFields();
      renderPreview();
      SPWF.toast("Field condition saved");
    });

    mountBuilder(
      document.getElementById("fCondBuilder"),
      function () { return state.fieldCond || { match: "all", rules: [] }; },
      function (cond) { state.fieldCond = cond; },
      "field"
    );
  }

  /* ── condition builder ────────────────────────────────── */

  function referenceQuestions() {
    if (!state.editing) return cfg.questions.slice();
    if (state.editingIndex < 0) return cfg.questions.slice();
    return cfg.questions.filter(function (q, i) { return i < state.editingIndex; });
  }

  function sourceOptions() {
    return [
      ["age", "Age"],
      ["field", "Standard field"],
      ["question", "Question"]
    ];
  }

  function opsFor(source) {
    if (source === "age") return ["gte", "gt", "lte", "lt", "eq"];
    if (source === "field") return ["eq", "neq", "answered", "not_answered"];
    return ["eq", "neq", "contains", "answered", "not_answered"];
  }

  function defaultRule(source, mode) {
    if (source === "age") return { source: "age", op: "gte", value: 16 };
    if (source === "field") {
      var fields = cfg.fields.filter(function (f) { return !f.locked; });
      return { source: "field", key: fields.length ? fields[0].key : "", op: "eq", value: "" };
    }
    var refs = mode === "field" ? cfg.questions.slice() : referenceQuestions();
    var q = refs[0];
    return {
      source: "question",
      key: q ? q.id : "",
      op: "eq",
      value: q && q.options && q.options.length ? q.options[0] : ""
    };
  }

  function builderHTML(cond, mode) {
    var c = cond && Array.isArray(cond.rules) ? cond : { match: "all", rules: [] };
    var rules = c.rules || [];
    var label = mode === "field" ? "Visible when" : "Shown when";

    var rows = rules.map(function (rule, i) {
      var sourceSel =
        '<select class="select select-sm rule-src" data-rule-source="' + i + '" aria-label="Condition source">' +
        sourceOptions()
          .map(function (s) {
            return '<option value="' + s[0] + '"' + (rule.source === s[0] ? " selected" : "") + ">" + esc(s[1]) + "</option>";
          })
          .join("") +
        "</select>";

      var keySel = "";
      if (rule.source === "field") {
        keySel =
          '<select class="select select-sm rule-key" data-rule-key="' + i + '" aria-label="Standard field">' +
          cfg.fields
            .filter(function (f) { return !f.locked; })
            .map(function (f) {
              return '<option value="' + esc(f.key) + '"' + (rule.key === f.key ? " selected" : "") + ">" + esc(f.label) + "</option>";
            })
            .join("") +
          "</select>";
      } else if (rule.source === "question") {
        var refs = mode === "field" ? cfg.questions.slice() : referenceQuestions();
        keySel =
          '<select class="select select-sm rule-key" data-rule-key="' + i + '" aria-label="Question">' +
          (refs.length
            ? refs
                .map(function (q) {
                  return '<option value="' + esc(q.id) + '"' + (rule.key === q.id ? " selected" : "") + ">" + esc(q.text) + "</option>";
                })
                .join("")
            : '<option value="">No earlier questions</option>') +
          "</select>";
      }

      var opSel =
        '<select class="select select-sm rule-op" data-rule-op="' + i + '" aria-label="Operator">' +
        opsFor(rule.source)
          .map(function (op) {
            return '<option value="' + op + '"' + (rule.op === op ? " selected" : "") + ">" + esc(SPWF.opLabel(op)) + "</option>";
          })
          .join("") +
        "</select>";

      var valHtml = "";
      if (rule.op !== "answered" && rule.op !== "not_answered") {
        if (rule.source === "age") {
          valHtml =
            '<input class="input input-sm rule-val" type="number" data-rule-value="' + i + '" value="' +
            esc(rule.value) + '" aria-label="Age">';
        } else if (rule.source === "field" && rule.key === "country") {
          valHtml =
            '<select class="select select-sm rule-val" data-rule-value="' + i + '" aria-label="Value">' +
            '<option value="">Value</option>' +
            COUNTRIES.map(function (c2) {
              return '<option value="' + c2[0] + '"' + (rule.value === c2[0] ? " selected" : "") + ">" + esc(c2[1]) + "</option>";
            }).join("") +
            "</select>";
        } else if (rule.source === "question") {
          var ref = questionById(rule.key);
          if (ref && ref.options && ref.options.length && ["eq", "neq", "contains", "in"].indexOf(rule.op) !== -1) {
            valHtml =
              '<select class="select select-sm rule-val" data-rule-value="' + i + '" aria-label="Value">' +
              ref.options
                .map(function (opt) {
                  return '<option value="' + esc(opt) + '"' + (rule.value === opt ? " selected" : "") + ">" + esc(opt) + "</option>";
                })
                .join("") +
              "</select>";
          } else {
            valHtml =
              '<input class="input input-sm rule-val" data-rule-value="' + i + '" value="' +
              esc(rule.value) + '" aria-label="Value">';
          }
        } else {
          valHtml =
            '<input class="input input-sm rule-val" data-rule-value="' + i + '" value="' +
            esc(rule.value) + '" aria-label="Value" placeholder="Value">';
        }
      }

      return (
        '<div class="rule-row">' + sourceSel + keySel + opSel + valHtml +
        '<button type="button" class="icon-btn rose rule-remove" data-rule-remove="' + i + '" title="Remove rule">' +
        icon("x", "icon-sm") + "</button></div>"
      );
    }).join("");

    var matchHtml = "";
    if (rules.length > 1) {
      matchHtml =
        '<label class="check">Match <select class="select select-sm" data-cond-match="1" style="width:78px">' +
        '<option value="all"' + (c.match !== "any" ? " selected" : "") + ">all</option>" +
        '<option value="any"' + (c.match === "any" ? " selected" : "") + ">any</option></select></label>";
    }

    var desc = SPWF.describeCondition(c, cfg);
    var preview = rules.length
      ? label + " <strong>" + esc(desc) + "</strong>"
      : "Always shown";

    return (
      '<div class="cond-builder">' +
      (rules.length
        ? '<div class="cond-top">' + matchHtml +
          '<span class="muted">' + (rules.length === 1 ? "1 rule" : rules.length + " rules") + "</span>" +
          '<span class="spacer"></span>' +
          '<button type="button" class="link-btn" data-cond-add="1">+ Add rule</button></div>'
        : '<div class="cond-top"><span class="muted">No condition — shown on every application.</span>' +
          '<span class="spacer"></span><button type="button" class="link-btn" data-cond-add="1">+ Add condition</button></div>') +
      (rules.length ? '<div class="rule-list">' + rows + "</div>" : "") +
      '<div class="cond-preview" data-cond-preview="1">' + preview + "</div>" +
      "</div>"
    );
  }

  function mountBuilder(container, getCond, setCond, mode) {
    if (!container) return;

    function draw() {
      var cond = getCond();
      if (!cond.match) cond.match = "all";
      if (!Array.isArray(cond.rules)) cond.rules = [];
      container.innerHTML = builderHTML(cond, mode);
      bind(cond);
    }

    function rerender() {
      var cond = getCond();
      container.innerHTML = builderHTML(cond, mode);
      bind(cond);
    }

    function bind(cond) {
      var match = container.querySelector("[data-cond-match]");
      if (match) {
        match.addEventListener("change", function () {
          cond.match = match.value;
          setCond(cond);
          rerender();
        });
      }

      container.querySelectorAll("[data-rule-source]").forEach(function (sel) {
        sel.addEventListener("change", function () {
          var idx = Number(sel.getAttribute("data-rule-source"));
          cond.rules[idx] = defaultRule(sel.value, mode);
          setCond(cond);
          rerender();
        });
      });

      container.querySelectorAll("[data-rule-key]").forEach(function (sel) {
        sel.addEventListener("change", function () {
          var idx = Number(sel.getAttribute("data-rule-key"));
          var rule = cond.rules[idx];
          rule.key = sel.value;
          if (rule.source === "question") {
            var q = questionById(rule.key);
            rule.value = q && q.options && q.options.length ? q.options[0] : "";
          } else {
            rule.value = "";
          }
          setCond(cond);
          rerender();
        });
      });

      container.querySelectorAll("[data-rule-op]").forEach(function (sel) {
        sel.addEventListener("change", function () {
          var idx = Number(sel.getAttribute("data-rule-op"));
          cond.rules[idx].op = sel.value;
          setCond(cond);
          rerender();
        });
      });

      container.querySelectorAll("[data-rule-value]").forEach(function (el) {
        el.addEventListener("input", function () {
          var idx = Number(el.getAttribute("data-rule-value"));
          cond.rules[idx].value = el.value;
          setCond(cond);
          var preview = container.querySelector("[data-cond-preview]");
          if (preview) {
            var label = mode === "field" ? "Visible when" : "Shown when";
            preview.innerHTML = cond.rules.length
              ? label + " <strong>" + esc(SPWF.describeCondition(cond, cfg)) + "</strong>"
              : "Always shown";
          }
        });
        el.addEventListener("change", function () {
          var idx = Number(el.getAttribute("data-rule-value"));
          cond.rules[idx].value = el.value;
          setCond(cond);
        });
      });

      container.querySelectorAll("[data-rule-remove]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          cond.rules.splice(Number(btn.getAttribute("data-rule-remove")), 1);
          setCond(cond);
          rerender();
        });
      });

      var add = container.querySelector("[data-cond-add]");
      if (add) {
        add.addEventListener("click", function () {
          cond.rules.push(defaultRule("age", mode));
          setCond(cond);
          rerender();
        });
      }
    }

    draw();
  }

  /* ── toolbar actions ──────────────────────────────────── */

  function openStudentView() {
    var encoded = encodeURIComponent(SPWF.encodeConfig(cfg));
    var url = "student.html#cfg=" + encoded;
    var win = null;
    try {
      win = window.open(url, "_blank");
    } catch (err) {
      win = null;
    }
    /* Popup blocked (or sandboxed preview): navigate in place so the
       configuration still reaches the student form. */
    if (!win) window.location.href = url;
  }

  document.getElementById("openStudent").addEventListener("click", openStudentView);
  document.getElementById("openStudentTop").addEventListener("click", function (e) {
    e.preventDefault();
    openStudentView();
  });

  document.getElementById("resetDemo").addEventListener("click", function () {
    if (!window.confirm("Reset the demo configuration?")) return;
    cfg = SPWF.reset();
    state.previewAnswers = {};
    state.previewValues = { country: "AE" };
    state.previewAge = 17;
    renderFields();
    renderQuestions();
    renderPreview();
    SPWF.toast("Demo configuration reset");
  });

  document.getElementById("addQuestion").innerHTML = icon("plus", "icon-sm") + "Add question";
  document.getElementById("addQuestion").addEventListener("click", function () {
    openQuestionModal(null);
  });

  document.getElementById("previewSubmit").addEventListener("click", previewSubmit);

  document.querySelectorAll("#ageQuick [data-age]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.previewAge = Number(btn.getAttribute("data-age"));
      renderPreview();
    });
  });

  document.getElementById("previewAge").addEventListener("change", function (e) {
    var next = Number(e.target.value);
    if (isNaN(next)) return;
    state.previewAge = Math.max(10, Math.min(60, next));
    renderPreview();
  });

  /* ── boot ─────────────────────────────────────────────── */

  renderFields();
  renderQuestions();
  renderPreview();
})();
