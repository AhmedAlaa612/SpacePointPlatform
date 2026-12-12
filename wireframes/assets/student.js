/* Student signup wireframe — conditions + file upload driven by the admin config. */
(function () {
  "use strict";

  var esc = SPWF.esc;
  var icon = SPWF.icon;

  var hash = window.location.hash || "";
  var hashCfg = null;
  if (hash.indexOf("#cfg=") === 0) {
    hashCfg = SPWF.decodeConfig(decodeURIComponent(hash.slice(5)));
  }
  var config = hashCfg || SPWF.load();
  if (hashCfg) SPWF.save(hashCfg);

  var root = document.getElementById("signupRoot");
  var topAge = document.getElementById("agePillTop");

  var state = {
    values: { country: "AE" },
    answers: {},
    errors: {},
    submitted: null
  };

  var COUNTRIES = [
    ["AE", "United Arab Emirates"],
    ["SA", "Saudi Arabia"],
    ["EG", "Egypt"],
    ["JO", "Jordan"],
    ["QA", "Qatar"],
    ["KW", "Kuwait"],
    ["BH", "Bahrain"],
    ["OM", "Oman"]
  ];

  function age() {
    return SPWF.ageFromDob(state.values.date_of_birth);
  }

  function ctx() {
    return { age: age(), values: state.values, answers: state.answers };
  }

  function resolved() {
    return SPWF.resolve(config, ctx());
  }

  function questionById(id) {
    return (config.questions || []).filter(function (q) { return q.id === id; })[0] || null;
  }

  function countrySelect(value) {
    return (
      '<select class="select" data-field="country">' +
      '<option value="">Select country</option>' +
      COUNTRIES.map(function (c) {
        return '<option value="' + c[0] + '"' + (value === c[0] ? " selected" : "") + ">" + esc(c[1]) + "</option>";
      }).join("") +
      "</select>"
    );
  }

  function fieldControl(field) {
    var value = state.values[field.key] || "";
    if (field.key === "country") return countrySelect(value);
    if (field.key === "date_of_birth") {
      var today = new Date().toISOString().slice(0, 10);
      return '<input class="input" type="date" max="' + today + '" data-field="date_of_birth" value="' + esc(value) + '">';
    }
    var type = field.type === "password" ? "password" : field.type === "email" ? "email" : field.type === "tel" ? "tel" : "text";
    var placeholder = "";
    if (field.key === "phone") placeholder = "+971 50 000 0000";
    if (field.key === "parent_info") placeholder = "Name and phone number";
    if (field.key === "city") placeholder = "City";
    if (field.key === "nationality") placeholder = "Nationality";
    if (field.key === "invite_code") placeholder = "Optional code";
    return (
      '<input class="input" type="' + type + '" data-field="' + esc(field.key) + '" ' +
      'value="' + esc(value) + '"' + (placeholder ? ' placeholder="' + esc(placeholder) + '"' : "") + ">"
    );
  }

  function fieldHTML(field) {
    var err = state.errors["f:" + field.key] || "";
    var label = esc(field.label) + (field.required ? '<span class="req">*</span>' : "");
    if (field.key === "date_of_birth") {
      var a = age();
      label += '<span class="age-pill">' + (a === null ? "Age —" : "Age <strong>" + a + "</strong>") + "</span>";
    }
    return (
      '<div class="field' + (err ? " has-error" : "") + '" data-fwrap="' + esc(field.key) + '">' +
      '<label class="label">' + label + "</label>" +
      fieldControl(field) +
      '<div class="field-error">' + esc(err) + "</div>" +
      "</div>"
    );
  }

  function render() {
    var currentAge = age();
    topAge.textContent = currentAge === null ? "Age —" : "Age " + currentAge;

    if (state.submitted) {
      root.innerHTML = successHTML();
      bindSuccess();
      return;
    }

    var live = resolved();
    var visible = live.fields;
    var sectionOrder = [];
    var bySection = {};
    visible.forEach(function (f) {
      var section = f.section || "Details";
      if (!bySection[section]) {
        bySection[section] = [];
        sectionOrder.push(section);
      }
      bySection[section].push(f);
    });

    var sectionsHtml = sectionOrder
      .map(function (section) {
        return (
          '<div class="form-section">' +
          '<div class="section-head"><span class="section-title">' + esc(section) + '</span><span class="section-rule"></span></div>' +
          bySection[section].map(fieldHTML).join("") +
          "</div>"
        );
      })
      .join("");

    var questions = live.questions;
    var questionTitle = sectionOrder.indexOf("Additional details") === -1 ? "Additional details" : "Questions";
    var questionsHtml = questions.length
      ? '<div class="form-section">' +
        '<div class="section-head"><span class="section-title">' + esc(questionTitle) + '</span><span class="section-rule"></span></div>' +
        questions
          .map(function (q) {
            var wrap = SPWF.questionFieldHTML(q, state.answers[q.id]);
            var err = state.errors["q:" + q.id];
            if (err) {
              wrap = wrap.replace('class="field"', 'class="field has-error"');
              wrap = wrap.replace(
                '<div class="field-error" data-qerror="' + esc(q.id) + '"></div>',
                '<div class="field-error" data-qerror="' + esc(q.id) + '">' + esc(err) + "</div>"
              );
            }
            return wrap;
          })
          .join("") +
        "</div>"
      : "";

    var liveFieldKeys = {};
    live.fields.forEach(function (f) { liveFieldKeys["f:" + f.key] = true; });
    live.questions.forEach(function (q) { liveFieldKeys["q:" + q.id] = true; });
    var errorList = Object.keys(state.errors).filter(function (k) { return liveFieldKeys[k]; });
    var errorHtml = errorList.length
      ? '<div class="error-box">' + icon("alert", "icon-sm") +
        "<ul>" + errorList.map(function (k) { return "<li>" + esc(state.errors[k]) + "</li>"; }).join("") + "</ul></div>"
      : "";

    var actionQ = questions.filter(function (q) {
      var m = SPWF.matcherFor(q);
      return m && String(state.answers[q.id] || "") === String(m.when_value);
    })[0];

    root.innerHTML =
      '<form id="signupForm" novalidate>' +
      sectionsHtml +
      questionsHtml +
      '<div class="form-section">' +
      '<div class="section-head"><span class="section-title">Submit</span><span class="section-rule"></span></div>' +
      errorHtml +
      '<div class="actions">' +
      '<button type="submit" class="btn btn-primary">Create account</button>' +
      (actionQ ? '<span class="chip chip-purple">' + icon("check", "icon-sm") + "Internship application will be created</span>" : "") +
      "</div></div>" +
      "</form>";

    bindForm();
  }

  function bindForm() {
    var form = document.getElementById("signupForm");
    if (!form) return;

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      submit();
    });

    form.addEventListener("input", function (e) {
      var el = e.target;
      if (el.dataset.field) {
        state.values[el.dataset.field] = el.value;
        if (el.dataset.field === "date_of_birth") {
          render();
        }
      }
      if (el.dataset.answer) {
        applyAnswerInput(el);
      }
    });

    form.addEventListener("change", function (e) {
      var el = e.target;
      if (el.dataset.field) {
        state.values[el.dataset.field] = el.value;
        render();
        return;
      }
      if (el.dataset.answerFile) {
        var q = questionById(el.dataset.answerFile);
        if (el.files && el.files[0]) {
          state.answers[q ? q.id : el.dataset.answerFile] = {
            name: el.files[0].name,
            size: el.files[0].size
          };
        }
        render();
        return;
      }
      if (el.dataset.answer) {
        applyAnswerInput(el);
        render();
      }
    });

    form.addEventListener("click", function (e) {
      var t = e.target.closest ? e.target.closest("[data-template]") : null;
      if (!t) return;
      e.preventDefault();
      var q = questionById(t.getAttribute("data-template"));
      var template = q && q.config && q.config.template;
      SPWF.toast("Template download: " + ((template && template.filename) || "consent-template.pdf") + " (wireframe placeholder)");
    });
  }

  function applyAnswerInput(el) {
    var id = el.dataset.answer;
    var q = questionById(id);
    if (!q) return;
    if (q.type === "multiple_choice") {
      var form = document.getElementById("signupForm");
      var checked = [].slice
        .call(form.querySelectorAll('input[name="q_' + id + '"]'))
        .filter(function (i) { return i.checked; })
        .map(function (i) { return i.value; });
      state.answers[id] = checked;
    } else if (q.type === "radio") {
      if (el.checked) state.answers[id] = el.value;
    } else {
      state.answers[id] = el.value;
    }
  }

  function visibleAnswerList() {
    var live = resolved();
    return live.questions.map(function (q) {
      return { question: q, value: live.answers[q.id] };
    });
  }

  function missingErrors() {
    var errors = {};
    var live = resolved();
    live.fields.forEach(function (f) {
      if (f.required && !SPWF.isPresent(state.values[f.key])) {
        errors["f:" + f.key] = f.label + " is required.";
      }
    });
    live.questions.forEach(function (q) {
      if (q.required && !SPWF.isPresent(live.answers[q.id])) {
        errors["q:" + q.id] = q.text + " is required.";
      }
    });
    return errors;
  }

  function submit() {
    state.errors = missingErrors();
    if (Object.keys(state.errors).length) {
      render();
      return;
    }
    var currentAge = age();
    var matchedAction = null;
    var answered = visibleAnswerList();
    answered.forEach(function (row) {
      var m = SPWF.matcherFor(row.question);
      if (m && String(row.value || "") === String(m.when_value)) matchedAction = m;
    });
    var files = answered
      .filter(function (row) { return row.question.type === "file" && row.value && row.value.name; })
      .map(function (row) { return row.value.name; });

    state.submitted = {
      age: currentAge,
      email: state.values.email || "—",
      roleRequest: matchedAction ? matchedAction.role_request : null,
      consent: files,
      answered: answered,
      values: SPWF.clone(state.values)
    };
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function formatValue(q, value) {
    if (q.type === "file") return value && value.name ? value.name : "Not uploaded";
    if (Array.isArray(value)) return value.join(", ");
    return SPWF.isPresent(value) ? String(value) : "Not answered";
  }

  function successHTML() {
    var s = state.submitted;
    var rows = [
      ["Email", s.email],
      ["Age", s.age === null ? "—" : String(s.age)],
      [
        "Internship application",
        s.roleRequest ? "Pending review created" : "Not created"
      ],
      ["Consent document", s.consent.length ? s.consent.join(", ") : "Not required"]
    ];

    var answersHtml = s.answered
      .filter(function (row) { return SPWF.isPresent(row.value); })
      .map(function (row) {
        return (
          '<div class="summary-row"><span>' + esc(row.question.text) + "</span><span>" +
          esc(formatValue(row.question, row.value)) + "</span></div>"
        );
      })
      .join("");

    var payload = {
      full_name: s.values.full_name || "",
      email: s.values.email || "",
      date_of_birth: s.values.date_of_birth || "",
      age: s.age,
      answers: s.answered.reduce(function (acc, row) {
        acc[row.question.id] = row.value || null;
        return acc;
      }, {}),
      creates_role_request: s.roleRequest
    };

    return (
      '<div class="success">' +
      '<div class="success-badge">' + icon("check") + "</div>" +
      '<h2 class="title-sm">Account created</h2>' +
      '<div class="summary">' +
      rows
        .map(function (r) {
          return '<div class="summary-row"><span>' + esc(r[0]) + "</span><span>" + esc(r[1]) + "</span></div>";
        })
        .join("") +
      answersHtml +
      "</div>" +
      (s.roleRequest
        ? '<div class="actions"><span class="chip chip-green">' + icon("check", "icon-sm") +
          "Internship request queued for review</span></div>"
        : "") +
      '<details class="payload"><summary>Submission payload</summary><pre>' +
      esc(JSON.stringify(payload, null, 2)) + "</pre></details>" +
      '<div class="actions">' +
      '<button type="button" class="btn btn-outline" id="editAnswers">Edit answers</button>' +
      '<a class="btn btn-ghost" href="admin.html">Open admin view</a>' +
      "</div></div>"
    );
  }

  function bindSuccess() {
    var edit = document.getElementById("editAnswers");
    if (edit) {
      edit.addEventListener("click", function () {
        state.submitted = null;
        state.errors = {};
        render();
        window.scrollTo({ top: 0, behavior: "smooth" });
      });
    }
  }

  document.querySelectorAll("[data-age]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.values.date_of_birth = SPWF.dobForAge(btn.getAttribute("data-age"));
      state.submitted = null;
      state.errors = {};
      render();
    });
  });

  document.getElementById("resetForm").addEventListener("click", function () {
    state = { values: { country: "AE" }, answers: {}, errors: {}, submitted: null };
    render();
  });

  render();
})();
