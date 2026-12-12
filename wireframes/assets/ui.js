/* Tiny shared UI helpers: inline icons + question field renderer. */
(function () {
  "use strict";

  var ICONS = {
    plus: '<path d="M8 3v10M3 8h10"/>',
    pencil: '<path d="M11.3 2.7l2 2L6 12l-2.6.6L4 10l7.3-7.3z"/>',
    trash: '<path d="M3 4.5h10M6.2 4.5V3h3.6v1.5M4.4 4.5l.5 9.1h6.2l.5-9.1"/>',
    x: '<path d="M4 4l8 8M12 4l-8 8"/>',
    download: '<path d="M8 2.5v7.5M5 7.5L8 10.5l3-3M3 13.5h10"/>',
    upload: '<path d="M8 10.5V3M5 6l3-3 3 3M3 13.5h10"/>',
    file: '<path d="M9 1.8H4.5v12.4h7V4.3L9 1.8zM9 1.8v2.5h2.5"/>',
    check: '<path d="M2.5 8.5l3.4 3.4L13.5 4"/>',
    arrowUp: '<path d="M8 12.5V3.5M4.5 7L8 3.5 11.5 7"/>',
    arrowDown: '<path d="M8 3.5v9M4.5 9L8 12.5 11.5 9"/>',
    chevronDown: '<path d="M4 6l4 4 4-4"/>',
    arrowLeft: '<path d="M12.5 8h-9M7 4.5L3.5 8 7 11.5"/>',
    arrowRight: '<path d="M3.5 8h9M9 4.5L12.5 8 9 11.5"/>',
    users: '<path d="M10.8 13.5v-1.2a2.6 2.6 0 00-2.6-2.6H4.6A2.6 2.6 0 002 12.3v1.2M6.4 7.2a2.4 2.4 0 100-4.8 2.4 2.4 0 000 4.8zM14 13.5v-1.2a2.6 2.6 0 00-1.9-2.5M10.4 2.5a2.4 2.4 0 010 4.7"/>',
    sliders: '<path d="M3 5h10M3 11h10M6 3v4M10 9v4"/>',
    layout: '<path d="M2.5 2.5h11v11h-11zM2.5 6.5h11M6.5 6.5v7"/>',
    shield: '<path d="M8 1.8l5 2v4.1c0 3-2.1 5.3-5 6.3-2.9-1-5-3.3-5-6.3V3.8l5-2z"/>',
    alert: '<path d="M8 5.5v3.5M8 11.6v.1M7 2.4L1.7 12a1 1 0 00.9 1.5h10.8a1 1 0 00.9-1.5L9 2.4a1.15 1.15 0 00-2 0z"/>',
    sparkle: '<path d="M8 1.8l1.5 4.7L14.2 8l-4.7 1.5L8 14.2 6.5 9.5 1.8 8l4.7-1.5L8 1.8z"/>',
    lock: '<path d="M4 7V5a4 4 0 018 0v2M3 7h10v7H3z"/>'
  };

  function icon(name, cls) {
    var body = ICONS[name] || "";
    return (
      '<svg class="icon ' + (cls || "") + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" ' +
      'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + "</svg>"
    );
  }

  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function typeLabel(type) {
    return {
      text: "Short text",
      textarea: "Long text",
      number: "Number",
      date: "Date",
      url: "URL",
      radio: "Single choice",
      multiple_choice: "Multiple choice",
      file: "File upload"
    }[type] || type;
  }

  function fileAccept(config) {
    var accept = config && Array.isArray(config.accept) ? config.accept : [];
    return accept.join(",");
  }

  function templateButtonHTML(q) {
    var template = q.config && q.config.template;
    if (!template || !template.filename) return "";
    return (
      '<button type="button" class="btn btn-outline btn-sm" data-template="' + esc(q.id) + '">' +
      icon("download", "icon-sm") + "Download template</button>"
    );
  }

  function fileFieldHTML(q, value, attrs) {
    var cfg = q.config || {};
    var name = value && value.name ? value.name : "";
    var accept = fileAccept(cfg);
    var max = cfg.max_mb ? cfg.max_mb + " MB max" : "";
    return (
      '<div class="file-field">' +
      '<div class="file-row">' +
      templateButtonHTML(q) +
      '<label class="btn btn-outline btn-sm file-pick">' + icon("upload", "icon-sm") +
      "Upload signed copy" +
      '<input type="file" ' + attrs + (accept ? ' accept="' + esc(accept) + '"' : "") + ">" +
      "</label>" +
      (max ? '<span class="chip">' + esc(max) + "</span>" : "") +
      "</div>" +
      '<div class="file-name" data-file-label="' + esc(q.id) + '">' +
      (name ? icon("file", "icon-sm") + "<span>" + esc(name) + "</span>" : "") +
      "</div>" +
      (name ? "" : '<div class="file-empty">No file selected</div>') +
      "</div>"
    );
  }

  function questionFieldHTML(q, value, options) {
    var opts = options || {};
    var attrBase = opts.attr || 'data-answer="' + esc(q.id) + '"';
    var req = q.required ? '<span class="req">*</span>' : "";
    var body = "";

    if (q.type === "radio" || q.type === "multiple_choice") {
      var selected = q.type === "multiple_choice" ? (Array.isArray(value) ? value : []) : value;
      body =
        '<div class="choice-list">' +
        (q.options || [])
          .map(function (opt, i) {
            var checked =
              q.type === "multiple_choice"
                ? selected.indexOf(opt) !== -1
                : String(selected || "") === String(opt);
            var inputType = q.type === "multiple_choice" ? "checkbox" : "radio";
            return (
              '<label class="choice"><input type="' + inputType + '" name="q_' + esc(q.id) + '" ' +
              'value="' + esc(opt) + '" ' + attrBase + (checked ? " checked" : "") + ">" +
              "<span>" + esc(opt) + "</span></label>"
            );
          })
          .join("") +
        "</div>";
    } else if (q.type === "file") {
      body = fileFieldHTML(q, value, opts.fileAttr || 'data-answer-file="' + esc(q.id) + '"');
    } else if (q.type === "textarea") {
      body =
        '<textarea class="textarea" rows="3" ' + attrBase + ">" +
        esc(value || "") + "</textarea>";
    } else {
      var inputType = q.type === "number" ? "number" : q.type === "date" ? "date" : q.type === "url" ? "url" : "text";
      body =
        '<input class="input" type="' + inputType + '" ' + attrBase +
        ' value="' + esc(value || "") + '"' +
        (q.type === "url" ? ' placeholder="https://"' : "") + ">";
    }

    return (
      '<div class="field" data-qwrap="' + esc(q.id) + '">' +
      '<label class="label">' + esc(q.text) + req + "</label>" +
      body +
      '<div class="field-error" data-qerror="' + esc(q.id) + '"></div>' +
      "</div>"
    );
  }

  function matcherFor(q) {
    return q.config && q.config.action ? q.config.action : null;
  }

  function toast(message) {
    var wrap = document.getElementById("toastWrap");
    if (!wrap) return;
    var node = document.createElement("div");
    node.className = "toast";
    node.innerHTML = icon("check", "icon-sm") + "<span>" + esc(message) + "</span>";
    wrap.appendChild(node);
    window.setTimeout(function () {
      node.style.opacity = "0";
      node.style.transition = "opacity .2s";
      window.setTimeout(function () {
        if (node.parentNode) node.parentNode.removeChild(node);
      }, 220);
    }, 2600);
  }

  window.SPWF = window.SPWF || {};
  window.SPWF.toast = toast;
  window.SPWF.icon = icon;
  window.SPWF.esc = esc;
  window.SPWF.typeLabel = typeLabel;
  window.SPWF.fileAccept = fileAccept;
  window.SPWF.questionFieldHTML = questionFieldHTML;
  window.SPWF.templateButtonHTML = templateButtonHTML;
  window.SPWF.matcherFor = matcherFor;
})();
