/* Shared demo config + condition engine for the wireframe.
   Pub/sub via localStorage; admin edits persist and the student view reads it. */
(function () {
  "use strict";

  var KEY = "spwf.apply.config.v1";

  var DEFAULT_CONFIG = {
    role: "student",
    fields: [
      { key: "full_name", label: "Full name", section: "Account", type: "text", enabled: true, required: true, locked: true, condition: null },
      { key: "email", label: "Email", section: "Account", type: "email", enabled: true, required: true, locked: true, condition: null },
      { key: "password", label: "Password", section: "Account", type: "password", enabled: true, required: true, locked: true, condition: null },
      { key: "phone", label: "Phone number", section: "Profile", type: "tel", enabled: true, required: true, locked: false, condition: null },
      { key: "date_of_birth", label: "Date of birth", section: "Profile", type: "date", enabled: true, required: true, locked: false, condition: null },
      { key: "nationality", label: "Nationality", section: "Profile", type: "text", enabled: true, required: false, locked: false, condition: null },
      { key: "country", label: "Country", section: "Location", type: "country", enabled: true, required: true, locked: false, condition: null },
      { key: "city", label: "City", section: "Location", type: "text", enabled: true, required: false, locked: false, condition: null },
      { key: "invite_code", label: "Invite / referral code", section: "Referral", type: "text", enabled: true, required: false, locked: false, condition: null },
      {
        key: "parent_info",
        label: "Parent / guardian contact",
        section: "Guardian",
        type: "text",
        enabled: true,
        required: true,
        locked: false,
        condition: { match: "all", rules: [{ source: "age", op: "lt", value: 18 }] }
      }
    ],
    questions: [
      {
        id: "q_source",
        text: "How did you hear about SpacePoint?",
        type: "radio",
        required: false,
        enabled: true,
        options: ["School", "Instagram", "Friend", "Other"],
        config: {},
        condition: null
      },
      {
        id: "q_interest",
        text: "Are you interested in a SpacePoint internship?",
        type: "radio",
        required: true,
        enabled: true,
        options: ["Yes", "No"],
        config: { action: { role_request: "intern", when_value: "Yes" } },
        condition: { match: "all", rules: [{ source: "age", op: "gte", value: 16 }] }
      },
      {
        id: "q_university",
        text: "University / institution",
        type: "text",
        required: true,
        enabled: true,
        options: [],
        config: {},
        condition: { match: "all", rules: [{ source: "question", key: "q_interest", op: "eq", value: "Yes" }] }
      },
      {
        id: "q_major",
        text: "Major / field of study",
        type: "text",
        required: false,
        enabled: true,
        options: [],
        config: {},
        condition: { match: "all", rules: [{ source: "question", key: "q_interest", op: "eq", value: "Yes" }] }
      },
      {
        id: "q_student_id",
        text: "University / student ID number",
        type: "text",
        required: true,
        enabled: true,
        options: [],
        config: {},
        condition: { match: "all", rules: [{ source: "question", key: "q_interest", op: "eq", value: "Yes" }] }
      },
      {
        id: "q_start",
        text: "Preferred internship start date",
        type: "date",
        required: false,
        enabled: true,
        options: [],
        config: {},
        condition: { match: "all", rules: [{ source: "question", key: "q_interest", op: "eq", value: "Yes" }] }
      },
      {
        id: "q_consent",
        text: "Signed guardian consent document",
        type: "file",
        required: true,
        enabled: true,
        options: [],
        config: {
          accept: [".pdf", ".jpg", ".png"],
          max_mb: 10,
          template: { filename: "SpacePoint-Guardian-Consent.pdf" }
        },
        condition: {
          match: "all",
          rules: [
            { source: "question", key: "q_interest", op: "eq", value: "Yes" },
            { source: "age", op: "lt", value: 18 }
          ]
        }
      }
    ]
  };

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (!raw) return clone(DEFAULT_CONFIG);
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.fields) || !Array.isArray(parsed.questions)) {
        return clone(DEFAULT_CONFIG);
      }
      return parsed;
    } catch (err) {
      return clone(DEFAULT_CONFIG);
    }
  }

  function save(cfg) {
    try {
      localStorage.setItem(KEY, JSON.stringify(cfg));
    } catch (err) {
      /* private mode — the page still works from memory */
    }
  }

  function reset() {
    try {
      localStorage.removeItem(KEY);
    } catch (err) {
      /* noop */
    }
    return clone(DEFAULT_CONFIG);
  }

  function ageFromDob(dob) {
    if (!dob) return null;
    var d = new Date(String(dob) + "T00:00:00");
    if (isNaN(d.getTime())) return null;
    var now = new Date();
    var age = now.getFullYear() - d.getFullYear();
    var m = now.getMonth() - d.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < d.getDate())) age--;
    return age >= 0 ? age : null;
  }

  function dobForAge(age) {
    var d = new Date();
    d.setFullYear(d.getFullYear() - Number(age));
    return d.toISOString().slice(0, 10);
  }

  function isPresent(v) {
    if (v === null || v === undefined) return false;
    if (typeof v === "string") return v.trim().length > 0;
    if (Array.isArray(v)) return v.length > 0;
    if (typeof v === "object") return Object.keys(v).length > 0;
    return true;
  }

  function evalRule(rule, ctx) {
    if (!rule) return true;
    var actual;
    if (rule.source === "age") actual = ctx.age;
    else if (rule.source === "field") actual = ctx.values ? ctx.values[rule.key] : undefined;
    else actual = ctx.answers ? ctx.answers[rule.key] : undefined;

    var op = rule.op || "eq";

    if (op === "answered") return isPresent(actual);
    if (op === "not_answered") return !isPresent(actual);
    if (actual === null || actual === undefined || actual === "") return false;

    switch (op) {
      case "eq":
        return String(actual) === String(rule.value);
      case "neq":
        return String(actual) !== String(rule.value);
      case "in":
        return Array.isArray(rule.value)
          ? rule.value.map(String).indexOf(String(actual)) !== -1
          : String(actual) === String(rule.value);
      case "not_in":
        return Array.isArray(rule.value)
          ? rule.value.map(String).indexOf(String(actual)) === -1
          : String(actual) !== String(rule.value);
      case "contains":
        if (Array.isArray(actual)) return actual.map(String).indexOf(String(rule.value)) !== -1;
        return String(actual)
          .split(",")
          .map(function (s) { return s.trim(); })
          .indexOf(String(rule.value)) !== -1;
      case "gte":
        return Number(actual) >= Number(rule.value);
      case "gt":
        return Number(actual) > Number(rule.value);
      case "lte":
        return Number(actual) <= Number(rule.value);
      case "lt":
        return Number(actual) < Number(rule.value);
      default:
        return true;
    }
  }

  function evalCondition(cond, ctx) {
    if (!cond || !Array.isArray(cond.rules) || cond.rules.length === 0) return true;
    var results = cond.rules.map(function (rule) { return evalRule(rule, ctx); });
    return cond.match === "any" ? results.some(Boolean) : results.every(Boolean);
  }

  function visibleFields(cfg, ctx) {
    return (cfg.fields || []).filter(function (f) {
      return f.enabled !== false && (f.locked || evalCondition(f.condition, ctx));
    });
  }

  function visibleQuestions(cfg, ctx) {
    return (cfg.questions || []).filter(function (q) {
      return q.enabled !== false && evalCondition(q.condition, ctx);
    });
  }

  /* Ordered resolver: a hidden question's answer must never drive another
     condition. Walk fields then questions in display order and only carry
     forward values/answers whose owner is itself visible. */
  function resolve(cfg, base) {
    var age = base.age;
    var values = {};
    var fields = [];

    (cfg.fields || []).forEach(function (f) {
      if (f.enabled === false) return;
      var ok = f.locked || evalCondition(f.condition, { age: age, values: values, answers: {} });
      if (!ok) return;
      fields.push(f);
      if (isPresent(base.values ? base.values[f.key] : null)) values[f.key] = base.values[f.key];
    });

    var answers = {};
    var questions = [];

    (cfg.questions || []).forEach(function (q) {
      if (q.enabled === false) return;
      var ok = evalCondition(q.condition, { age: age, values: values, answers: answers });
      if (!ok) return;
      questions.push(q);
      if (isPresent(base.answers ? base.answers[q.id] : null)) answers[q.id] = base.answers[q.id];
    });

    return { age: age, values: values, answers: answers, fields: fields, questions: questions };
  }

  function opLabel(op) {
    return {
      eq: "is",
      neq: "is not",
      in: "is one of",
      not_in: "is none of",
      contains: "includes",
      answered: "is answered",
      not_answered: "is empty",
      gte: "≥",
      gt: ">",
      lte: "≤",
      lt: "<"
    }[op] || op;
  }

  function fieldLabel(cfg, key) {
    var f = (cfg.fields || []).filter(function (x) { return x.key === key; })[0];
    return f ? f.label : key;
  }

  function questionLabel(cfg, key) {
    var q = (cfg.questions || []).filter(function (x) { return x.id === key; })[0];
    return q ? q.text : "Removed question";
  }

  function describeRule(rule, cfg) {
    if (!rule) return "";
    if (rule.source === "age") {
      return "Age " + (opLabel(rule.op) === rule.op ? rule.op : opLabel(rule.op)) + " " + rule.value;
    }
    if (rule.source === "field") {
      var fl = fieldLabel(cfg, rule.key);
      if (rule.op === "answered" || rule.op === "not_answered") return fl + " " + opLabel(rule.op);
      return fl + " " + opLabel(rule.op) + " " + rule.value;
    }
    var ql = questionLabel(cfg, rule.key);
    if (rule.op === "answered" || rule.op === "not_answered") return ql + " " + opLabel(rule.op);
    return ql + " " + opLabel(rule.op) + " " + rule.value;
  }

  function describeCondition(cond, cfg) {
    if (!cond || !cond.rules || cond.rules.length === 0) return "";
    var parts = cond.rules.map(function (r) { return describeRule(r, cfg); });
    return parts.join(cond.match === "any" ? " or " : " and ");
  }

  function encodeConfig(cfg) {
    try {
      return btoa(unescape(encodeURIComponent(JSON.stringify(cfg))));
    } catch (err) {
      return "";
    }
  }

  function decodeConfig(raw) {
    try {
      return JSON.parse(decodeURIComponent(escape(atob(raw))));
    } catch (err) {
      return null;
    }
  }

  window.SPWF = window.SPWF || {};
  window.SPWF.KEY = KEY;
  window.SPWF.DEFAULT_CONFIG = DEFAULT_CONFIG;
  window.SPWF.clone = clone;
  window.SPWF.load = load;
  window.SPWF.save = save;
  window.SPWF.reset = reset;
  window.SPWF.ageFromDob = ageFromDob;
  window.SPWF.dobForAge = dobForAge;
  window.SPWF.isPresent = isPresent;
  window.SPWF.evalCondition = evalCondition;
  window.SPWF.visibleFields = visibleFields;
  window.SPWF.visibleQuestions = visibleQuestions;
  window.SPWF.resolve = resolve;
  window.SPWF.describeCondition = describeCondition;
  window.SPWF.describeRule = describeRule;
  window.SPWF.opLabel = opLabel;
  window.SPWF.fieldLabel = fieldLabel;
  window.SPWF.questionLabel = questionLabel;
  window.SPWF.encodeConfig = encodeConfig;
  window.SPWF.decodeConfig = decodeConfig;
})();
